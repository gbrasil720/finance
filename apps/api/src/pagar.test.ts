// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { somarMeses, statusDe } from "./modules/pagar/datas";
import { loadApp } from "./test-helpers";

test("somarMeses clamps to the end of the month", () => {
  expect(somarMeses("2026-01-31", 1)).toBe("2026-02-28");
  expect(somarMeses("2026-01-31", 2)).toBe("2026-03-31");
  expect(somarMeses("2026-11-15", 3)).toBe("2027-02-15");
});

test("status is derived from dates and approval", () => {
  const base = {
    canceladoEm: null,
    pagoEm: null,
    requerAprovacao: false,
    aprovadoEm: null,
  };
  const hoje = "2026-12-12";
  expect(statusDe({ ...base, vencimento: "2026-12-11" }, hoje)).toBe("vencida");
  expect(statusDe({ ...base, vencimento: hoje }, hoje)).toBe("hoje");
  expect(statusDe({ ...base, vencimento: "2026-12-13" }, hoje)).toBe(
    "a_vencer",
  );
  expect(
    statusDe({ ...base, requerAprovacao: true, vencimento: hoje }, hoje),
  ).toBe("aprovacao");
  expect(statusDe({ ...base, pagoEm: hoje, vencimento: hoje }, hoje)).toBe(
    "paga",
  );
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("contas a pagar", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `p${Date.now()}`;
  let admin: Headers;
  let fin: Headers;
  let aprov: Headers;
  let outra: Headers;
  let contaId: string;
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers: Headers,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;
  const p = () => mod.appRouter.pagar;
  type Titulo = {
    id: string;
    valor: number;
    status: string;
    vencimento: string;
    parcela: number;
  };

  beforeAll(async () => {
    mod = await loadApp(url as string);
    admin = await mod.signUp(`a${run}@teste.dev`);
    fin = await mod.signUp(`f${run}@teste.dev`);
    aprov = await mod.signUp(`v${run}@teste.dev`);
    outra = await mod.signUp(`o${run}@teste.dev`);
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
    const orgId = (await org(admin, `a-${run}`))?.id as string;
    await org(outra, `o-${run}`);
    for (const [h, email, role] of [
      [fin, `f${run}@teste.dev`, "financeiro"],
      [aprov, `v${run}@teste.dev`, "aprovador"],
    ] as const) {
      const inv = await mod.auth.api.createInvitation({
        headers: admin,
        body: { email, role, organizationId: orgId },
      });
      await mod.auth.api.acceptInvitation({
        headers: h,
        body: { invitationId: inv.id },
      });
      await mod.auth.api.setActiveOrganization({
        headers: h,
        body: { organizationId: orgId },
      });
    }
    const conta = await call<{ id: string }>(
      mod.appRouter.tesouraria.conta.criar,
      {
        nome: "Banco",
        tipo: "corrente",
        saldoInicial: 1_000_000,
        dataSaldoInicial: "2026-01-01",
      },
      admin,
    );
    contaId = conta.id;
  });

  test("installments split the total and keep the remainder on the first", async () => {
    const parcelas = await call<Titulo[]>(
      p().criar,
      {
        descricao: "Notebook",
        valor: 10_000,
        vencimento: "2027-01-31",
        repetir: { modo: "parcelado", vezes: 3 },
      },
      fin,
    );
    expect(parcelas.map((t) => t.valor)).toEqual([3_334, 3_333, 3_333]);
    expect(parcelas.map((t) => t.vencimento)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
    ]);
  });

  test("approval limit, batch payment, statement and reversal", async () => {
    await expect(
      call(p().config.definir, { limiteAprovacao: 500_000 }, fin),
    ).rejects.toThrow(/FORBIDDEN|Forbidden/i);
    await call(p().config.definir, { limiteAprovacao: 500_000 }, admin);

    const [grande] = await call<Titulo[]>(
      p().criar,
      { descricao: "Aluguel", valor: 600_000, vencimento: "2027-02-05" },
      fin,
    );
    const [pequena] = await call<Titulo[]>(
      p().criar,
      {
        descricao: "Internet",
        valor: 19_990,
        vencimento: "2027-02-05",
        documento: "123",
      },
      fin,
    );
    expect(grande?.status ?? "").not.toBe("x");
    const abertas = await call<Titulo[]>(p().listar, {}, fin);
    expect(abertas.find((t) => t.id === grande?.id)?.status).toBe("aprovacao");

    await expect(
      call(
        p().pagar,
        {
          ids: [grande?.id, pequena?.id],
          contaFinanceiraId: contaId,
          data: "2027-02-05",
        },
        fin,
      ),
    ).rejects.toThrow(/aguarda aprovação/);
    await expect(call(p().aprovar, { ids: [grande?.id] }, fin)).rejects.toThrow(
      /FORBIDDEN|Forbidden/i,
    );
    await call(p().aprovar, { ids: [grande?.id] }, aprov);

    const r = await call<{ pagas: number; total: number }>(
      p().pagar,
      {
        ids: [grande?.id, pequena?.id],
        contaFinanceiraId: contaId,
        data: "2027-02-05",
      },
      fin,
    );
    expect(r).toEqual({ pagas: 2, total: 619_990 });
    await expect(
      call(
        p().pagar,
        { ids: [pequena?.id], contaFinanceiraId: contaId, data: "2027-02-05" },
        fin,
      ),
    ).rejects.toThrow(/já foi paga/);

    const [banco] = await call<{ saldo: number }[]>(
      mod.appRouter.tesouraria.conta.listar,
      {},
      fin,
    );
    expect(banco?.saldo).toBe(1_000_000 - 619_990);

    // The payment movement cannot be deleted from the statement directly.
    const ext = await call<{ movimentos: { id: string; descricao: string }[] }>(
      mod.appRouter.tesouraria.extrato,
      { contaId, de: "2027-02-01", ate: "2027-02-28" },
      fin,
    );
    expect(ext.movimentos.map((m) => m.descricao)).toContain(
      "Pagamento: Internet",
    );
    await expect(
      call(
        mod.appRouter.tesouraria.movimento.excluir,
        { id: ext.movimentos[0]?.id },
        fin,
      ),
    ).rejects.toThrow(/estorne a baixa/);

    await call(p().estornar, { id: pequena?.id }, fin);
    const [depois] = await call<{ saldo: number }[]>(
      mod.appRouter.tesouraria.conta.listar,
      {},
      fin,
    );
    expect(depois?.saldo).toBe(1_000_000 - 600_000);
    const pagas = await call<Titulo[]>(p().listar, { situacao: "pagas" }, fin);
    expect(pagas.map((t) => t.id)).toEqual([grande?.id]);

    // Any edit of an approved título asks for a new approval.
    const [nova] = await call<Titulo[]>(
      p().criar,
      { descricao: "Reforma", valor: 700_000, vencimento: "2027-03-01" },
      fin,
    );
    await call(p().aprovar, { ids: [nova?.id] }, admin);
    const { id: outroFornecedor } = await call<{ id: string }>(
      mod.appRouter.cadastros.pessoa.criar,
      { nome: "Outro fornecedor", fornecedor: true },
      admin,
    );
    await call(
      p().atualizar,
      {
        id: nova?.id,
        dados: {
          descricao: "Reforma",
          pessoaId: outroFornecedor,
          valor: 700_000,
          vencimento: "2027-03-01",
        },
      },
      fin,
    );
    const lista = await call<Titulo[]>(p().listar, {}, fin);
    expect(lista.find((t) => t.id === nova?.id)?.status).toBe("aprovacao");

    await call(p().cancelar, { id: nova?.id }, fin);
    await expect(call(p().cancelar, { id: nova?.id }, fin)).rejects.toThrow(
      /cancelada/,
    );
  });

  test("tenants stay isolated", async () => {
    const [minha] = await call<Titulo[]>(p().listar, {}, fin);
    expect(await call(p().listar, {}, outra)).toEqual([]);
    await expect(
      call(
        p().pagar,
        { ids: [minha?.id], contaFinanceiraId: contaId, data: "2027-02-05" },
        outra,
      ),
    ).rejects.toThrow(/não encontrado/);
    // A foreign account id is refused through the composite FK.
    const [contaOutra] = await call<{ id: string }[]>(
      mod.appRouter.tesouraria.conta.listar,
      { incluirInativos: true },
      outra,
    );
    expect(contaOutra).toBeUndefined();
    await expect(
      call(
        p().criar,
        {
          descricao: "X",
          valor: 100,
          vencimento: "2027-01-01",
          contaFinanceiraId: contaId,
        },
        outra,
      ),
    ).rejects.toThrow(/não encontrado/);
  });
});
