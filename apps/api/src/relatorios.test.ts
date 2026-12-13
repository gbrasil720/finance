// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("relatórios", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `rl${Date.now()}`;
  let admin: Headers;
  let leitor: Headers;
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers: Headers,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;

  beforeAll(async () => {
    mod = await loadApp(url as string);
    admin = await mod.signUp(`a${run}@teste.dev`);
    leitor = await mod.signUp(`l${run}@teste.dev`);
    const org = await mod.auth.api.createOrganization({
      headers: admin,
      body: {
        name: run,
        slug: run,
        cnpj: "11222333000181",
        regimeTributario: "simples",
      },
    });
    const inv = await mod.auth.api.createInvitation({
      headers: admin,
      body: {
        email: `l${run}@teste.dev`,
        role: "leitor",
        organizationId: org?.id as string,
      },
    });
    await mod.auth.api.acceptInvitation({
      headers: leitor,
      body: { invitationId: inv.id },
    });
    await mod.auth.api.setActiveOrganization({
      headers: leitor,
      body: { organizationId: org?.id as string },
    });
  });

  test("accrual totals by account, centre and month", async () => {
    const criarConta = (codigo: string, nome: string) =>
      call<{ id: string }>(
        mod.appRouter.cadastros.conta.criar,
        { codigo, nome },
        admin,
      );
    await criarConta("1", "Receitas");
    await criarConta("4", "Despesas");
    const vendas = (await criarConta("1.1", "Vendas")).id;
    const aluguel = (await criarConta("4.1", "Aluguel")).id;
    const loja = (
      await call<{ id: string }>(
        mod.appRouter.cadastros.centroCusto.criar,
        { nome: "Loja" },
        admin,
      )
    ).id;
    const lancar = (
      mod_: "pagar" | "receber",
      valor: number,
      competencia: string | undefined,
      contaId: string,
      centroCustoId?: string,
    ) =>
      call<{ id: string }[]>(
        mod.appRouter[mod_].criar,
        {
          descricao: "Lançamento",
          valor,
          vencimento: "2032-05-10",
          competencia,
          contaId,
          centroCustoId,
        },
        admin,
      );
    await lancar("receber", 100_000, "2032-04-15", vendas);
    await lancar("receber", 50_000, undefined, vendas, loja); // vencimento: maio
    await lancar("pagar", 30_000, "2032-04-01", aluguel, loja);
    await lancar("receber", 5_000, "2032-04-20", aluguel, loja); // reembolso
    await lancar("pagar", 1_000, "2032-07-01", aluguel); // fora do período
    const [cancelado] = await lancar("pagar", 9_000, "2032-04-02", aluguel);
    await call(mod.appRouter.pagar.cancelar, { id: cancelado?.id }, admin);

    type Linha = {
      contaId: string;
      centroCustoId: string | null;
      mes: string;
      valor: number;
    };
    const linhas = await call<Linha[]>(
      mod.appRouter.relatorios.competencia,
      { de: "2032-04", ate: "2032-06" },
      leitor,
    );
    const nome = (id: string | null) =>
      id === vendas
        ? "vendas"
        : id === aluguel
          ? "aluguel"
          : id === loja
            ? "loja"
            : id;
    expect(
      linhas
        .map((l) => [nome(l.contaId), nome(l.centroCustoId), l.mes, l.valor])
        .sort(),
    ).toEqual([
      ["aluguel", "loja", "2032-04", -25_000],
      ["vendas", null, "2032-04", 100_000],
      ["vendas", "loja", "2032-05", 50_000],
    ]);

    await expect(
      call(
        mod.appRouter.relatorios.competencia,
        { de: "2032-06", ate: "2032-04" },
        leitor,
      ),
    ).rejects.toThrow();
  });
  test("sheet export asks to connect Google first", async () => {
    await expect(
      call(mod.appRouter.relatorios.planilha, {}, leitor),
    ).rejects.toThrow(/Conecte sua conta Google/);
  });

  test("background refresh drops non-members and records failures", async () => {
    const { planilhaGoogle } = await import(
      "@gestor-financeiro/db/schema/relatorios"
    );
    const { sincronizarPlanilhas } = await import(
      "./modules/relatorios/planilha"
    );
    const sessao = (await mod.ctx(leitor)).session;
    const organizationId = sessao?.session.activeOrganizationId as string;
    await mod.signUp(`x${run}@teste.dev`);
    const [estranho] = await mod.db
      .select({ id: mod.user.id })
      .from(mod.user)
      .where(mod.eq(mod.user.email, `x${run}@teste.dev`));
    const antiga = new Date(Date.now() - 2 * 3600_000);
    const linhas = await mod.db
      .insert(planilhaGoogle)
      .values([
        {
          organizationId,
          userId: sessao?.user.id as string,
          spreadsheetId: "s-leitor",
          sincronizadaEm: antiga,
        },
        {
          organizationId,
          userId: estranho?.id as string,
          spreadsheetId: "s-estranho",
          sincronizadaEm: antiga,
        },
      ])
      .returning();
    expect(await sincronizarPlanilhas()).toBeGreaterThanOrEqual(2);
    const depois = await mod.db
      .select()
      .from(planilhaGoogle)
      .where(mod.eq(planilhaGoogle.organizationId, organizationId));
    // Not a member: removed, nothing more is sent to that Drive.
    expect(depois.map((p) => p.spreadsheetId)).toEqual(["s-leitor"]);
    // Member without Google linked: kept, failure recorded, not retried this hour.
    expect(depois[0]?.erro).toMatch(/Conecte sua conta Google/);
    expect(await sincronizarPlanilhas()).toBe(0);
    expect(linhas).toHaveLength(2);
  });
});
