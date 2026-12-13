// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("orçamento", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `o${Date.now()}`;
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

  test("targets, consolidated view, realised and copy from last year", async () => {
    const o = mod.appRouter.orcamento;
    const criarConta = (codigo: string, nome: string) =>
      call<{ id: string }>(
        mod.appRouter.cadastros.conta.criar,
        { codigo, nome },
        admin,
      );
    await criarConta("4", "Despesas");
    const aluguel = (await criarConta("4.1", "Aluguel")).id;
    const insumos = (await criarConta("4.2", "Insumos")).id;
    const loja = (
      await call<{ id: string }>(
        mod.appRouter.cadastros.centroCusto.criar,
        { nome: "Loja" },
        admin,
      )
    ).id;
    const ano = 2031;

    await call(
      o.definir,
      {
        ano,
        centroCustoId: null,
        itens: [
          { contaId: aluguel, mes: 1, valor: 300_000 },
          { contaId: aluguel, mes: 2, valor: 300_000 },
        ],
      },
      admin,
    );
    await call(
      o.definir,
      {
        ano,
        centroCustoId: loja,
        itens: [{ contaId: aluguel, mes: 1, valor: 50_000 }],
      },
      admin,
    );
    // Upsert, then zero deletes.
    await call(
      o.definir,
      {
        ano,
        centroCustoId: null,
        itens: [
          { contaId: aluguel, mes: 1, valor: 320_000 },
          { contaId: aluguel, mes: 2, valor: 0 },
        ],
      },
      admin,
    );

    type Lista = {
      contas: { id: string; codigo: string }[];
      orcado: { contaId: string; mes: number; valor: number }[];
      realizado: { contaId: string; mes: number; valor: number }[];
    };
    const lista = (centroCustoId?: string | null, a = ano) =>
      call<Lista>(o.listar, { ano: a, centroCustoId }, leitor);
    const pares = (rows: Lista["orcado"]) =>
      rows
        .map((r) => [
          r.contaId === aluguel ? "aluguel" : "insumos",
          r.mes,
          r.valor,
        ])
        .sort();
    expect((await lista()).contas.map((c) => c.codigo)).toEqual([
      "4",
      "4.1",
      "4.2",
    ]);
    expect(pares((await lista()).orcado)).toEqual([["aluguel", 1, 370_000]]);
    expect(pares((await lista(null)).orcado)).toEqual([
      ["aluguel", 1, 320_000],
    ]);
    expect(pares((await lista(loja)).orcado)).toEqual([["aluguel", 1, 50_000]]);

    // Realised: by competência, cancelled ignored, centre filter.
    const titulo = (valor: number, competencia: string, centro?: string) =>
      call<{ id: string }[]>(
        mod.appRouter.pagar.criar,
        {
          descricao: "Compra",
          valor,
          vencimento: "2031-03-10",
          competencia,
          contaId: insumos,
          centroCustoId: centro,
        },
        admin,
      );
    await titulo(10_000, "2030-02-05");
    await titulo(20_000, "2030-02-20", loja);
    const [cancelada] = await titulo(99_000, "2030-02-01");
    await call(mod.appRouter.pagar.cancelar, { id: cancelada?.id }, admin);
    expect(pares((await lista(undefined, 2030)).realizado)).toEqual([
      ["insumos", 2, 30_000],
    ]);
    expect(pares((await lista(null, 2030)).realizado)).toEqual([
      ["insumos", 2, 10_000],
    ]);

    // Copy last year's realised (general budget) with +10%, replacing 2031.
    expect(
      await call(
        o.copiar,
        { ano, centroCustoId: null, fonte: "realizado", ajustePct: 10 },
        admin,
      ),
    ).toEqual({ linhas: 1 });
    expect(pares((await lista(null)).orcado)).toEqual([["insumos", 2, 11_000]]);
    expect(pares((await lista(loja)).orcado)).toEqual([["aluguel", 1, 50_000]]);

    await expect(
      call(
        o.definir,
        {
          ano,
          centroCustoId: null,
          itens: [{ contaId: aluguel, mes: 1, valor: 1 }],
        },
        leitor,
      ),
    ).rejects.toThrow(/FORBIDDEN|Forbidden/i);
    await expect(
      call(
        o.definir,
        {
          ano,
          centroCustoId: null,
          itens: [{ contaId: crypto.randomUUID(), mes: 1, valor: 1 }],
        },
        admin,
      ),
    ).rejects.toThrow(/não encontrado/);
  });
});
