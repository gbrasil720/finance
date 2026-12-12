// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("tesouraria", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `t${Date.now()}`;
  let a: Headers;
  let b: Headers;
  let leitor: Headers;
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers: Headers,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;
  const t = () => mod.appRouter.tesouraria;
  type Conta = { id: string; saldo: number; nome: string };

  beforeAll(async () => {
    mod = await loadApp(url as string);
    a = await mod.signUp(`a${run}@teste.dev`);
    b = await mod.signUp(`b${run}@teste.dev`);
    leitor = await mod.signUp(`l${run}@teste.dev`);
    const org = (headers: Headers, slug: string) =>
      mod.auth.api.createOrganization({
        headers,
        body: {
          name: slug,
          slug,
          cnpj: "11222333000181",
          regimeTributario: "simples",
        },
      });
    const orgA = await org(a, `a-${run}`);
    await org(b, `b-${run}`);
    const inv = await mod.auth.api.createInvitation({
      headers: a,
      body: {
        email: `l${run}@teste.dev`,
        role: "leitor",
        organizationId: orgA?.id as string,
      },
    });
    await mod.auth.api.acceptInvitation({
      headers: leitor,
      body: { invitationId: inv.id },
    });
    await mod.auth.api.setActiveOrganization({
      headers: leitor,
      body: { organizationId: orgA?.id as string },
    });
  });

  test("balances, transfers, statement and deletes", async () => {
    const banco = await call<Conta>(
      t().conta.criar,
      {
        nome: "Itaú",
        tipo: "corrente",
        saldoInicial: 100_000,
        dataSaldoInicial: "2026-01-01",
      },
      a,
    );
    const caixa = await call<Conta>(
      t().conta.criar,
      { nome: "Caixa loja", tipo: "caixa", dataSaldoInicial: "2026-01-01" },
      a,
    );
    await expect(
      call(
        t().conta.criar,
        { nome: "Itaú", tipo: "poupanca", dataSaldoInicial: "2026-01-01" },
        a,
      ),
    ).rejects.toThrow(/Já existe/);

    await call(
      t().movimento.lancar,
      {
        contaId: banco.id,
        data: "2026-02-10",
        tipo: "saida",
        valor: 1_990,
        descricao: "Tarifa",
      },
      a,
    );
    await expect(
      call(
        t().movimento.lancar,
        {
          contaId: banco.id,
          data: "2025-12-31",
          tipo: "entrada",
          valor: 1,
          descricao: "X",
        },
        a,
      ),
    ).rejects.toThrow(/começa em 01\/01\/2026/);
    await expect(
      call(
        t().movimento.lancar,
        {
          contaId: banco.id,
          data: "2026-02-10",
          tipo: "entrada",
          valor: 0,
          descricao: "X",
        },
        a,
      ),
    ).rejects.toThrow(/maior que zero/);

    const { transferenciaId } = await call<{ transferenciaId: string }>(
      t().movimento.transferir,
      {
        origemId: banco.id,
        destinoId: caixa.id,
        data: "2026-03-01",
        valor: 20_000,
      },
      a,
    );
    expect(transferenciaId).toBeTruthy();

    const contas = await call<Conta[]>(t().conta.listar, {}, a);
    const saldo = Object.fromEntries(contas.map((c) => [c.nome, c.saldo]));
    expect(saldo).toEqual({ "Caixa loja": 20_000, Itaú: 78_010 });

    const ext = await call<{
      saldoAnterior: number;
      saldoFinal: number;
      movimentos: { id: string; saldo: number; descricao: string }[];
    }>(
      t().extrato,
      { contaId: banco.id, de: "2026-03-01", ate: "2026-03-31" },
      a,
    );
    expect(ext.saldoAnterior).toBe(98_010);
    expect(ext.movimentos.map((m) => m.descricao)).toEqual([
      "Transferência para Caixa loja",
    ]);
    expect(ext.saldoFinal).toBe(78_010);

    // Deleting one leg removes the whole transfer.
    const r = await call<{ removidos: number }>(
      t().movimento.excluir,
      { id: ext.movimentos[0]?.id },
      a,
    );
    expect(r.removidos).toBe(2);
    const depois = await call<Conta[]>(t().conta.listar, {}, a);
    expect(depois.find((c) => c.nome === "Caixa loja")?.saldo).toBe(0);

    await expect(
      call(
        t().conta.atualizar,
        {
          id: banco.id,
          dados: {
            nome: "Itaú",
            tipo: "corrente",
            dataSaldoInicial: "2026-03-01",
          },
        },
        a,
      ),
    ).rejects.toThrow(/movimentos antes/);

    // Clearing an optional field on a full edit really clears it.
    const dados = {
      nome: "Caixa loja",
      tipo: "caixa",
      dataSaldoInicial: "2026-01-01",
    };
    await call(
      t().conta.atualizar,
      { id: caixa.id, dados: { ...dados, banco: "X" } },
      a,
    );
    const limpa = await call<{ banco: string | null }>(
      t().conta.atualizar,
      { id: caixa.id, dados: { ...dados, banco: "" } },
      a,
    );
    expect(limpa.banco).toBeNull();
  });

  test("tenants and roles are isolated", async () => {
    const [contaA] = await call<Conta[]>(t().conta.listar, {}, a);
    // Another company cannot read, post to, or transfer into a's account.
    expect(await call<Conta[]>(t().conta.listar, {}, b)).toEqual([]);
    await expect(
      call(
        t().movimento.lancar,
        {
          contaId: contaA?.id,
          data: "2026-05-01",
          tipo: "entrada",
          valor: 100,
          descricao: "X",
        },
        b,
      ),
    ).rejects.toThrow(/não encontrado/);
    await expect(
      call(
        t().extrato,
        { contaId: contaA?.id, de: "2026-01-01", ate: "2026-01-31" },
        b,
      ),
    ).rejects.toThrow(/não encontrado/);

    // Even bypassing the API, the composite FK + RLS stop a cross-tenant row.
    const orgB = (await mod.auth.api.getSession({ headers: b }))?.session
      .activeOrganizationId;
    const { movimento } = await import(
      "@gestor-financeiro/db/schema/tesouraria"
    );
    await expect(
      mod.withTenant(orgB as string, (tx) =>
        tx.insert(movimento).values({
          organizationId: orgB as string,
          contaId: contaA?.id as string,
          data: "2026-05-01",
          valor: 1,
          descricao: "x",
        }),
      ),
    ).rejects.toThrow();

    expect(
      (await call<Conta[]>(t().conta.listar, {}, leitor)).length,
    ).toBeGreaterThan(0);
    await expect(
      call(
        t().movimento.lancar,
        {
          contaId: contaA?.id,
          data: "2026-05-01",
          tipo: "entrada",
          valor: 100,
          descricao: "X",
        },
        leitor,
      ),
    ).rejects.toThrow(/FORBIDDEN|Forbidden/i);
  });
});
