// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { hojeBR, somarDias } from "./modules/pagar/datas";
import { loadApp } from "./test-helpers";

test("somarDias crosses months and years", () => {
  expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
  expect(somarDias("2026-03-01", -1)).toBe("2026-02-28");
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("contas a receber", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `r${Date.now()}`;
  let admin: Headers;
  let leitor: Headers;
  let contaId: string;
  const hoje = hojeBR();
  const dia = (n: number) => somarDias(hoje, n);
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers: Headers,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;
  const r = () => mod.appRouter.receber;
  type Titulo = {
    id: string;
    valor: number;
    status: string;
    pessoa: string | null;
  };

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
    const conta = await call<{ id: string }>(
      mod.appRouter.tesouraria.conta.criar,
      {
        nome: "Banco",
        tipo: "corrente",
        saldoInicial: 0,
        dataSaldoInicial: "2026-01-01",
      },
      admin,
    );
    contaId = conta.id;
    // A low approval limit must not affect receivables.
    await call(
      mod.appRouter.pagar.config.definir,
      { limiteAprovacao: 100 },
      admin,
    );
  });

  test("portfolio, receipt, reversal and separation from payables", async () => {
    const cliente = async (nome: string) =>
      (
        await call<{ id: string }>(
          mod.appRouter.cadastros.pessoa.criar,
          { nome, cliente: true, telefone: "11999998888" },
          admin,
        )
      ).id;
    const ana = await cliente("Ana Doces");
    const bia = await cliente("Bia Café");
    const novo = (
      descricao: string,
      pessoaId: string,
      valor: number,
      n: number,
    ) =>
      call<Titulo[]>(
        r().criar,
        { descricao, pessoaId, valor, vencimento: dia(n) },
        admin,
      );
    const [a1] = await novo("Venda 1", ana, 10_000, -10);
    await novo("Venda 2", ana, 20_000, -45);
    await novo("Venda 3", bia, 50_000, -100);
    const [futura] = await novo("Venda 4", bia, 7_000, 5);

    const abertas = await call<Titulo[]>(r().listar, {}, admin);
    expect(abertas).toHaveLength(4);
    expect(abertas.every((t) => t.status !== "aprovacao")).toBe(true);
    expect(abertas[0]?.pessoa).toBe("Bia Café");
    expect(await call(mod.appRouter.pagar.listar, {}, admin)).toEqual([]);

    const c = await call<{
      aging: { faixa: string; total: number; quantidade: number }[];
      devedores: { nome: string; total: number; telefone: string }[];
    }>(r().carteira, {}, admin);
    const faixa = (f: string) => c.aging.find((x) => x.faixa === f)?.total ?? 0;
    expect([
      faixa("a_vencer"),
      faixa("1_30"),
      faixa("31_60"),
      faixa("90_mais"),
    ]).toEqual([7_000, 10_000, 20_000, 50_000]);
    expect(c.devedores.map((d) => [d.nome, d.total])).toEqual([
      ["Bia Café", 50_000],
      ["Ana Doces", 30_000],
    ]);
    expect(c.devedores[0]?.telefone).toBe("11999998888");

    // Payables procedures cannot touch receivables.
    await expect(
      call(
        mod.appRouter.pagar.pagar,
        { ids: [a1?.id], contaFinanceiraId: contaId, data: hoje },
        admin,
      ),
    ).rejects.toThrow(/não encontrado/);

    await call(
      r().receber,
      { ids: [a1?.id, futura?.id], contaFinanceiraId: contaId, data: hoje },
      admin,
    );
    const [banco] = await call<{ saldo: number }[]>(
      mod.appRouter.tesouraria.conta.listar,
      {},
      admin,
    );
    expect(banco?.saldo).toBe(17_000);
    await expect(
      call(
        r().receber,
        { ids: [a1?.id], contaFinanceiraId: contaId, data: hoje },
        admin,
      ),
    ).rejects.toThrow(/já foi recebida/);

    const depois = await call<{ recebimentos: number; atrasoMedio: number }>(
      r().carteira,
      {},
      admin,
    );
    expect(depois.recebimentos).toBe(2);
    expect(depois.atrasoMedio).toBe(5); // (10 + 0) / 2

    await call(r().estornar, { id: futura?.id }, admin);
    const [apos] = await call<{ saldo: number }[]>(
      mod.appRouter.tesouraria.conta.listar,
      {},
      admin,
    );
    expect(apos?.saldo).toBe(10_000);

    await expect(
      call(r().criar, { descricao: "X", valor: 1, vencimento: hoje }, leitor),
    ).rejects.toThrow(/FORBIDDEN|Forbidden/i);
    expect(await call<Titulo[]>(r().listar, {}, leitor)).toHaveLength(3);
  });
});
