// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

type Guia = { id: string; valor: number; vencimento: string } | null;
type Titulo = {
  id: string;
  valor: number;
  bruto: number;
  descricao: string;
  documento: string | null;
  vencimento: string;
  contaId: string | null;
  canceladoEm: string | null;
  retencoes: {
    tributo: string;
    valor: number;
    dispensada: boolean;
    guia: Guia;
  }[];
  origem: { id: string; tributo: string } | null;
};

describe.skipIf(!url)("retenções na fonte", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `r${Date.now()}`;
  let admin: Headers;
  let outra: Headers;
  let contaId: string;
  let categoriaId: string;
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers: Headers = admin,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;
  const p = () => mod.appRouter.pagar;
  const r = () => mod.appRouter.receber;
  const todas = (fn: Parameters<typeof mod.call>[0], h = admin) =>
    call<Titulo[]>(fn, { situacao: "todas" }, h);

  beforeAll(async () => {
    mod = await loadApp(url as string);
    admin = await mod.signUp(`a${run}@teste.dev`);
    outra = await mod.signUp(`o${run}@teste.dev`);
    for (const [h, slug] of [
      [admin, `a-${run}`],
      [outra, `o-${run}`],
    ] as const)
      await mod.auth.api.createOrganization({
        headers: h,
        body: {
          name: slug,
          slug,
          cnpj: "11222333000181",
          regimeTributario: "presumido",
        },
      });
    contaId = (
      await call<{ id: string }>(mod.appRouter.tesouraria.conta.criar, {
        nome: "Banco",
        tipo: "corrente",
        saldoInicial: 10_000_000,
        dataSaldoInicial: "2026-01-01",
      })
    ).id;
    categoriaId = (
      await call<{ id: string }>(mod.appRouter.cadastros.conta.criar, {
        codigo: "9",
        nome: "Consultoria",
      })
    ).id;
  });

  test("a service bought: net to the supplier and one guide per tax", async () => {
    const [t] = await call<Titulo[]>(p().criar, {
      descricao: "Consultoria contábil",
      valor: 10_000_00,
      vencimento: "2027-03-10",
      competencia: "2027-02-01",
      contaId: categoriaId,
      retencoes: [
        { tributo: "irrf", aliquota: 150 },
        { tributo: "csrf", aliquota: 465 },
        { tributo: "inss", aliquota: 1100, base: 6_000_00 },
        { tributo: "iss", aliquota: 200 },
      ],
    });
    expect(t?.valor).toBe(10_000_00 - 150_00 - 465_00 - 660_00 - 200_00);

    const lista = await todas(p().listar);
    const origem = lista.find((x) => x.id === t?.id);
    expect(origem?.bruto).toBe(10_000_00);
    const guias = Object.fromEntries(
      (origem?.retencoes ?? []).map((x) => [x.tributo, x.guia]),
    );
    // IRRF/CSRF from the expected payment (10/03): 20/04 is a Tuesday.
    expect(guias.irrf).toMatchObject({
      valor: 150_00,
      vencimento: "2027-04-20",
    });
    expect(guias.csrf).toMatchObject({
      valor: 465_00,
      vencimento: "2027-04-20",
    });
    // INSS/ISS from the service month (02/2027): 20/03 is a Saturday.
    expect(guias.inss).toMatchObject({
      valor: 660_00,
      vencimento: "2027-03-19",
    });
    expect(guias.iss).toMatchObject({
      valor: 200_00,
      vencimento: "2027-03-10",
    });

    const darf = lista.find((x) => x.id === guias.irrf?.id);
    expect(darf).toMatchObject({
      documento: "DARF 1708",
      contaId: categoriaId,
      origem: { id: t?.id, tributo: "irrf" },
    });

    // Paying on 05/04 moves IRRF/CSRF to 20/05; INSS stays.
    await call(p().pagar, {
      ids: [t?.id],
      contaFinanceiraId: contaId,
      data: "2027-04-05",
    });
    const depois = (await todas(p().listar)).find((x) => x.id === t?.id);
    const venc = Object.fromEntries(
      (depois?.retencoes ?? []).map((x) => [x.tributo, x.guia?.vencimento]),
    );
    expect(venc).toMatchObject({
      irrf: "2027-05-20",
      csrf: "2027-05-20",
      inss: "2027-03-19",
    });
  });

  test("small CSRF is waived without a guide", async () => {
    const [t] = await call<Titulo[]>(p().criar, {
      descricao: "Manutenção",
      valor: 200_00,
      vencimento: "2027-03-10",
      retencoes: [{ tributo: "csrf", aliquota: 465 }],
    });
    expect(t?.valor).toBe(200_00);
    const origem = (await todas(p().listar)).find((x) => x.id === t?.id);
    expect(origem?.retencoes[0]).toMatchObject({
      valor: 0,
      dispensada: true,
      guia: null,
    });
  });

  test("editing replaces the guides; cancelling cancels them", async () => {
    const [t] = await call<Titulo[]>(p().criar, {
      descricao: "Limpeza",
      valor: 1_000_00,
      vencimento: "2027-03-10",
      retencoes: [{ tributo: "irrf", aliquota: 100 }],
    });
    const antes = (await todas(p().listar)).find((x) => x.id === t?.id);
    const guiaAntiga = antes?.retencoes[0]?.guia?.id;

    const editado = await call<Titulo>(p().atualizar, {
      id: t?.id,
      dados: {
        descricao: "Limpeza",
        valor: 1_000_00,
        vencimento: "2027-03-10",
        retencoes: [{ tributo: "inss", aliquota: 1100 }],
      },
    });
    expect(editado.valor).toBe(890_00);
    let lista = await todas(p().listar);
    expect(lista.find((x) => x.id === guiaAntiga)?.canceladoEm).toBeTruthy();
    const nova = lista.find((x) => x.id === t?.id)?.retencoes[0]?.guia;
    expect(nova).toMatchObject({ valor: 110_00 });

    // A paid guide blocks cancelling the origin.
    await call(p().pagar, {
      ids: [nova?.id],
      contaFinanceiraId: contaId,
      data: "2027-04-01",
    });
    await expect(call(p().cancelar, { id: t?.id })).rejects.toThrow(
      /guia de retenção paga/,
    );
    await call(p().estornar, { id: nova?.id });
    await call(p().cancelar, { id: t?.id });
    lista = await todas(p().listar);
    expect(lista.find((x) => x.id === nova?.id)?.canceladoEm).toBeTruthy();
  });

  test("rejects withholdings on installments and above the gross", async () => {
    await expect(
      call(p().criar, {
        descricao: "Parcelado",
        valor: 1_000_00,
        vencimento: "2027-03-10",
        repetir: { modo: "parcelado", vezes: 2 },
        retencoes: [{ tributo: "irrf", aliquota: 150 }],
      }),
    ).rejects.toThrow(/sem parcelas/);
    await expect(
      call(p().criar, {
        descricao: "Base alta",
        valor: 1_000_00,
        vencimento: "2027-03-10",
        retencoes: [{ tributo: "inss", aliquota: 1100, base: 2_000_00 }],
      }),
    ).rejects.toThrow(/maior que o valor bruto/);
  });

  test("a service sold: net to receive and credits by month", async () => {
    const [t] = await call<Titulo[]>(r().criar, {
      descricao: "Projeto",
      valor: 20_000_00,
      vencimento: "2027-03-15",
      retencoes: [
        { tributo: "irrf", aliquota: 150 },
        { tributo: "csrf", aliquota: 465 },
      ],
    });
    expect(t?.valor).toBe(20_000_00 - 300_00 - 930_00);
    const [aberto] = await call<Titulo[]>(r().criar, {
      descricao: "Em aberto",
      valor: 1_000_00,
      vencimento: "2027-03-20",
      retencoes: [{ tributo: "irrf", aliquota: 150 }],
    });
    // No guides on receivables.
    const lista = await todas(r().listar);
    expect(lista.find((x) => x.id === t?.id)?.retencoes[0]?.guia).toBeNull();

    await call(r().receber, {
      ids: [t?.id],
      contaFinanceiraId: contaId,
      data: "2027-03-16",
    });
    const meses = await call(r().retencoes, { ano: 2027 });
    // Only received títulos count; the open one does not.
    expect(meses).toEqual([
      {
        mes: "2027-03",
        irrf: 300_00,
        csrf: 930_00,
        inss: 0,
        iss: 0,
        total: 1_230_00,
      },
    ]);
    expect(aberto?.valor).toBe(985_00);
    // Another company sees none of it.
    expect(await call(r().retencoes, { ano: 2027 }, outra)).toEqual([]);
  });
});
