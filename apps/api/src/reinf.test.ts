// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;
const CNPJ = "11222333000181";
const PRESTADOR = "99888777000100";
const CLIENTE = "11444777000161";
const AUTONOMO = "52998224725";

type Resumo = {
  eventos: {
    evento: string;
    arquivo: string;
    contraparte: string | null;
    documentos: number;
    bruto: number;
    irrf: number;
    csrf: number;
    inss: number;
  }[];
  pendencias: string[];
  avisos: string[];
};

/** Names and texts of a stored (uncompressed) .zip. */
function unzip(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const out: Record<string, string> = {};
  let i = 0;
  while (v.getUint32(i, true) === 0x04034b50) {
    const tam = v.getUint32(i + 18, true);
    const n = v.getUint16(i + 26, true);
    const nome = dec.decode(bytes.subarray(i + 30, i + 30 + n));
    out[nome] = dec.decode(bytes.subarray(i + 30 + n, i + 30 + n + tam));
    i += 30 + n + tam;
  }
  return out;
}

describe.skipIf(!url)("EFD-Reinf", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `rf${Date.now()}`;
  let admin: Headers;
  let outra: Headers;
  let orgId: string;
  const call = async <O = unknown>(
    fn: Parameters<typeof mod.call>[0],
    input: unknown,
    headers: Headers = admin,
  ) =>
    mod.call(fn, input as never, {
      context: await mod.ctx(headers),
    }) as Promise<O>;
  const f = () => mod.appRouter.fiscal;

  beforeAll(async () => {
    mod = await loadApp(url as string);
    admin = await mod.signUp(`a${run}@teste.dev`);
    outra = await mod.signUp(`o${run}@teste.dev`);
    const org = await mod.auth.api.createOrganization({
      headers: admin,
      body: {
        name: `a-${run}`,
        slug: `a-${run}`,
        cnpj: CNPJ,
        regimeTributario: "presumido",
      },
    });
    orgId = org?.id as string;
    await mod.auth.api.createOrganization({
      headers: outra,
      body: {
        name: `o-${run}`,
        slug: `o-${run}`,
        cnpj: CNPJ,
        regimeTributario: "presumido",
      },
    });
  });

  test("events of the month from paid withholdings, then the .zip", async () => {
    const p = mod.appRouter.pagar;
    const r = mod.appRouter.receber;
    const pessoa = mod.appRouter.cadastros.pessoa;
    const conta = await call<{ id: string }>(
      mod.appRouter.tesouraria.conta.criar,
      {
        nome: "Banco",
        tipo: "corrente",
        saldoInicial: 10_000_000,
        dataSaldoInicial: "2027-01-01",
      },
    );
    const nova = (nome: string, documento: string) =>
      call<{ id: string }>(pessoa.criar, {
        nome,
        documento,
        fornecedor: true,
        cliente: true,
      });
    const prestador = await nova("Limpa Tudo", PRESTADOR);
    const cliente = await nova("Cliente", CLIENTE);
    const autonomo = await nova("Autônomo", AUTONOMO);

    // Services bought in 03/2027 with IRRF, CSRF and INSS; paid in 03.
    const [servico] = await call<{ id: string }[]>(p.criar, {
      descricao: "Limpeza março",
      pessoaId: prestador.id,
      documento: "NF 321",
      valor: 10_000_00,
      vencimento: "2027-03-10",
      competencia: "2027-03-01",
      retencoes: [
        { tributo: "irrf", aliquota: 100 },
        { tributo: "csrf", aliquota: 465 },
        { tributo: "inss", aliquota: 1100 },
      ],
    });
    // To a CPF the IRRF follows the progressive table, not the 1,5%:
    // 6.000 × 27,5% − 908,73 − (978,62 − 0,133145 × 6.000) = 561,52.
    const [pf] = await call<{ id: string; valor: number }[]>(p.criar, {
      descricao: "Consultoria PF",
      pessoaId: autonomo.id,
      valor: 6_000_00,
      vencimento: "2027-03-12",
      retencoes: [{ tributo: "irrf", aliquota: 150 }],
    });
    expect(pf?.valor).toBe(6_000_00 - 561_52);
    // Paid in April: out of March's R-4000.
    const [abril] = await call<{ id: string }[]>(p.criar, {
      descricao: "Paga em abril",
      pessoaId: prestador.id,
      valor: 1_000_00,
      vencimento: "2027-03-25",
      retencoes: [{ tributo: "irrf", aliquota: 150 }],
    });
    // Cancelled: out of everything.
    const [cancelado] = await call<{ id: string }[]>(p.criar, {
      descricao: "Cancelado",
      pessoaId: prestador.id,
      documento: "999",
      valor: 1_000_00,
      vencimento: "2027-03-15",
      retencoes: [{ tributo: "inss", aliquota: 1100 }],
    });
    await call(p.cancelar, { id: cancelado?.id });
    // Service sold with INSS withheld by the customer: R-2020.
    await call(r.criar, {
      descricao: "Mão de obra cedida",
      pessoaId: cliente.id,
      documento: "77",
      valor: 5_000_00,
      vencimento: "2027-03-20",
      competencia: "2027-03-01",
      retencoes: [{ tributo: "inss", aliquota: 1100 }],
    });
    const pagar = (ids: (string | undefined)[], data: string) =>
      call(p.pagar, { ids, contaFinanceiraId: conta.id, data });
    await pagar([servico?.id, pf?.id], "2027-03-15");
    await pagar([abril?.id], "2027-04-02");

    // No accountant on file yet: blocked, says what to fill in.
    const sem = await call<Resumo>(f().reinf, { mes: "2027-03" });
    expect(sem.eventos).toEqual([]);
    expect(sem.pendencias[0]).toMatch(/CPF do contador/);
    await expect(call(f().reinfArquivo, { mes: "2027-03" })).rejects.toThrow(
      /CPF do contador/,
    );
    await mod.auth.api.updateOrganization({
      headers: admin,
      body: {
        organizationId: orgId,
        data: {
          contadorNome: "Ana Contadora",
          contadorCpf: "529.982.247-25",
          contadorEmail: "ana@contab.dev",
        } as never,
      },
    });

    const res = await call<Resumo>(f().reinf, { mes: "2027-03" });
    expect(res.pendencias).toEqual([]);
    expect(res.eventos.map((e) => e.arquivo)).toEqual([
      "R-1000.xml",
      `R-2010-${PRESTADOR}.xml`,
      `R-2020-${CLIENTE}.xml`,
      "R-2099.xml",
      `R-4010-${AUTONOMO}.xml`,
      `R-4020-${PRESTADOR}.xml`,
      "R-4099.xml",
    ]);
    const ev = Object.fromEntries(res.eventos.map((e) => [e.evento, e]));
    expect(ev["R-2010"]).toMatchObject({
      documentos: 1,
      bruto: 10_000_00,
      inss: 1_100_00,
    });
    expect(ev["R-2020"]).toMatchObject({ bruto: 5_000_00, inss: 550_00 });
    expect(ev["R-4010"]).toMatchObject({ bruto: 6_000_00, irrf: 561_52 });
    expect(ev["R-4020"]).toMatchObject({
      documentos: 1,
      bruto: 10_000_00,
      irrf: 100_00,
      csrf: 465_00,
    });

    const arquivo = await call<File>(f().reinfArquivo, { mes: "2027-03" });
    expect(arquivo.name).toBe(`Reinf-${CNPJ}-2027-03.zip`);
    const xmls = unzip(new Uint8Array(await arquivo.arrayBuffer()));
    expect(Object.keys(xmls)).toEqual(res.eventos.map((e) => e.arquivo));
    const pj = xmls[`R-4020-${PRESTADOR}.xml`] ?? "";
    expect(pj).toContain(
      "<dtFG>2027-03-15</dtFG><vlrBruto>10000,00</vlrBruto>",
    );
    expect(pj).toContain("<vlrIR>100,00</vlrIR>");
    expect(pj).toContain("<vlrAgreg>465,00</vlrAgreg>");
    expect(pj).not.toContain("Signature");
    expect(xmls[`R-2010-${PRESTADOR}.xml`]).toContain(
      "<numDocto>321</numDocto><dtEmissaoNF>2027-03-01</dtEmissaoNF>",
    );

    // April: only the late payment (R-4020), no R-2000 series.
    // Production restrita unless asked; a receipt turns it into a rectification.
    expect(pj).toContain("<tpAmb>2</tpAmb>");
    const recibo = "1-00-1234-5678-9";
    const ret = unzip(
      new Uint8Array(
        await (
          await call<File>(f().reinfArquivo, {
            mes: "2027-03",
            ambiente: 1,
            recibos: {
              [`R-4020-${PRESTADOR}.xml`]: recibo,
              "R-2010-00000000000000.xml": recibo,
            },
          })
        ).arrayBuffer(),
      ),
    )[`R-4020-${PRESTADOR}.xml`];
    expect(ret).toContain(
      `<indRetif>2</indRetif><nrRecibo>${recibo}</nrRecibo>`,
    );
    expect(ret).toContain("<tpAmb>1</tpAmb>");
    // The audit log keeps only the receipts the month used.
    const logs = await mod.db
      .select({ data: mod.auditLog.data })
      .from(mod.auditLog)
      .where(mod.eq(mod.auditLog.organizationId, orgId));
    expect(
      logs
        .map((l) => (l.data as { recibos?: object } | null)?.recibos ?? {})
        .filter((r) => Object.keys(r).length),
    ).toEqual([{ [`R-4020-${PRESTADOR}.xml`]: recibo }]);
    await expect(
      call(f().reinf, { mes: "2027-03", recibos: { "R-4020.xml": "123" } }),
    ).rejects.toThrow();

    const abr = await call<Resumo>(f().reinf, { mes: "2027-04" });
    expect(abr.eventos.map((e) => e.evento)).toEqual([
      "R-1000",
      "R-4020",
      "R-4099",
    ]);

    // May: CSRF waived (R$ 9,30) still goes with its base; INSS with no
    // competência blocks the file, since the invoice month is unknown.
    const [pequeno] = await call<{ id: string }[]>(p.criar, {
      descricao: "Serviço pequeno",
      pessoaId: prestador.id,
      valor: 200_00,
      vencimento: "2027-05-10",
      retencoes: [
        { tributo: "irrf", aliquota: 150 },
        { tributo: "csrf", aliquota: 465 },
      ],
    });
    await pagar([pequeno?.id], "2027-05-10");
    const maio = await call<Resumo>(f().reinf, { mes: "2027-05" });
    expect(maio.eventos.find((e) => e.evento === "R-4020")).toMatchObject({
      irrf: 3_00,
      csrf: 0,
    });
    const xmlMaio = unzip(
      new Uint8Array(
        await (
          await call<File>(f().reinfArquivo, { mes: "2027-05" })
        ).arrayBuffer(),
      ),
    )[`R-4020-${PRESTADOR}.xml`];
    expect(xmlMaio).toContain(
      "<vlrBaseIR>200,00</vlrBaseIR><vlrIR>3,00</vlrIR><vlrBaseAgreg>200,00</vlrBaseAgreg></retencoes>",
    );
    await call(p.criar, {
      descricao: "Limpeza sem competência",
      pessoaId: prestador.id,
      documento: "500",
      valor: 1_000_00,
      vencimento: "2027-05-20",
      retencoes: [{ tributo: "inss", aliquota: 1100 }],
    });
    const semComp = await call<Resumo>(f().reinf, { mes: "2027-05" });
    expect(semComp.pendencias).toEqual([
      'Informe a competência (mês da nota) de "Limpeza sem competência"',
    ]);
  });

  test("natureza do rendimento: suggested, checked and sent", async () => {
    const p = mod.appRouter.pagar;
    const conta = await call<{ id: string }>(
      mod.appRouter.tesouraria.conta.criar,
      {
        nome: "Banco natureza",
        tipo: "corrente",
        saldoInicial: 10_000_000,
        dataSaldoInicial: "2027-01-01",
      },
    );
    await call(mod.appRouter.cadastros.conta.criar, {
      codigo: "8",
      nome: "Serviços",
    });
    const categoria = await call<{ id: string }>(
      mod.appRouter.cadastros.conta.criar,
      { codigo: "8.1", nome: "Vigilância" },
    );
    const nova = (nome: string, documento: string) =>
      call<{ id: string }>(mod.appRouter.cadastros.pessoa.criar, {
        nome,
        documento,
        fornecedor: true,
      });
    const vigia = await nova("Vigia Ltda", "45723174000110");
    const outro = await nova("Outra Vigia", "34028316000103");
    const sugerir = (input: object) =>
      call<{ codigo: string; origem: string } | null>(p.sugerirNatureza, input);

    expect(await sugerir({ pessoaId: vigia.id })).toBeNull();
    // IRRF at 1,5% where 15045 asks for 1%: saved anyway, warned in the Reinf.
    const [errado] = await call<{ id: string; naturezaRendimento: string }[]>(
      p.criar,
      {
        descricao: "Vigilância junho",
        pessoaId: vigia.id,
        contaId: categoria.id,
        valor: 4_000_00,
        vencimento: "2027-06-10",
        naturezaRendimento: "15045",
        retencoes: [{ tributo: "irrf", aliquota: 150 }],
      },
    );
    expect(errado?.naturezaRendimento).toBe("15045");
    // Without IRRF the natureza is not kept.
    const [semIr] = await call<{ naturezaRendimento: string | null }[]>(
      p.criar,
      {
        descricao: "Sem IR",
        pessoaId: outro.id,
        valor: 100_00,
        vencimento: "2027-06-10",
        naturezaRendimento: "15014",
      },
    );
    expect(semIr?.naturezaRendimento).toBeNull();
    await expect(
      call(p.criar, {
        descricao: "Código inventado",
        valor: 100_00,
        vencimento: "2027-06-10",
        naturezaRendimento: "20001",
        retencoes: [{ tributo: "irrf", aliquota: 150 }],
      }),
    ).rejects.toThrow();

    // The supplier's last one first; a new supplier gets the category's.
    expect(
      await sugerir({ pessoaId: vigia.id, contaId: categoria.id }),
    ).toEqual({
      codigo: "15045",
      origem: "fornecedor",
    });
    expect(
      await sugerir({ pessoaId: outro.id, contaId: categoria.id }),
    ).toEqual({
      codigo: "15045",
      origem: "categoria",
    });
    // Another company sees none of it.
    expect(
      await call(p.sugerirNatureza, { contaId: categoria.id }, outra),
    ).toBeNull();

    const [certo] = await call<{ id: string }[]>(p.criar, {
      descricao: "Consultoria junho",
      pessoaId: outro.id,
      valor: 2_000_00,
      vencimento: "2027-06-12",
      naturezaRendimento: "15014",
      retencoes: [
        { tributo: "irrf", aliquota: 150 },
        { tributo: "csrf", aliquota: 465 },
      ],
    });
    await call(p.pagar, {
      ids: [errado?.id, certo?.id],
      contaFinanceiraId: conta.id,
      data: "2027-06-15",
    });
    const jun = await call<Resumo>(f().reinf, { mes: "2027-06" });
    expect(jun.pendencias).toEqual([]);
    expect(jun.avisos).toEqual([
      '"Vigilância junho": 15045 (DARF 1708) retém IRRF de 1,00%, mas a alíquota aplicada foi 1,50%',
    ]);
    const xmls = unzip(
      new Uint8Array(
        await (
          await call<File>(f().reinfArquivo, { mes: "2027-06" })
        ).arrayBuffer(),
      ),
    );
    expect(xmls["R-4020-45723174000110.xml"]).toContain(
      "<idePgto><natRend>15045</natRend><infoPgto><dtFG>2027-06-15</dtFG>",
    );
    expect(xmls["R-4020-34028316000103.xml"]).toContain(
      "<natRend>15014</natRend>",
    );
  });

  test("natureza: CSRF-only PJ, DARF of the guide, fixed after payment", async () => {
    const p = mod.appRouter.pagar;
    const conta = await call<{ id: string }>(
      mod.appRouter.tesouraria.conta.criar,
      {
        nome: "Banco correção",
        tipo: "corrente",
        saldoInicial: 10_000_000,
        dataSaldoInicial: "2027-01-01",
      },
    );
    const categoria = await call<{ id: string }>(
      mod.appRouter.cadastros.conta.criar,
      { codigo: "8.2", nome: "Manutenção" },
    );
    const nova = (nome: string, documento: string) =>
      call<{ id: string }>(mod.appRouter.cadastros.pessoa.criar, {
        nome,
        documento,
        fornecedor: true,
      });
    const oficina = await nova("Oficina Ltda", "12345678000195");
    const locador = await nova("Locador", "39053344705");
    type Titulo = { id: string; naturezaRendimento: string | null };
    type Linha = Titulo & {
      documento: string | null;
      retencoes: {
        tributo: string;
        darf: string | null;
        guia: { documento: string | null } | null;
      }[];
    };
    const linha = async (id?: string) =>
      (await call<Linha[]>(p.listar, { situacao: "todas", busca: "" })).find(
        (t) => t.id === id,
      );

    // Maintenance of machines: CSRF without IRRF (RIR/2018, art. 716).
    const [manut] = await call<Titulo[]>(p.criar, {
      descricao: "Manutenção de máquinas",
      pessoaId: oficina.id,
      contaId: categoria.id,
      valor: 3_000_00,
      vencimento: "2027-07-10",
      naturezaRendimento: "15044",
      retencoes: [{ tributo: "csrf", aliquota: 465 }],
    });
    expect(manut?.naturezaRendimento).toBe("15044");
    // To a PF, CSRF alone does not take a natureza.
    const [pfCsrf] = await call<Titulo[]>(p.criar, {
      descricao: "CSRF de PF",
      pessoaId: locador.id,
      valor: 1_000_00,
      vencimento: "2027-07-10",
      naturezaRendimento: "13002",
      retencoes: [{ tributo: "csrf", aliquota: 465 }],
    });
    expect(pfCsrf?.naturezaRendimento).toBeNull();

    // IRRF guide: rent to a PF is DARF 3208; with no natureza, 0588.
    const [aluguel] = await call<Titulo[]>(p.criar, {
      descricao: "Aluguel julho",
      pessoaId: locador.id,
      contaId: categoria.id,
      valor: 8_000_00,
      vencimento: "2027-07-05",
      naturezaRendimento: "13002",
      retencoes: [{ tributo: "irrf", aliquota: 150 }],
    });
    const [semNat] = await call<Titulo[]>(p.criar, {
      descricao: "Autônomo julho",
      pessoaId: locador.id,
      valor: 8_000_00,
      vencimento: "2027-07-05",
      retencoes: [{ tributo: "irrf", aliquota: 150 }],
    });
    expect((await linha(aluguel?.id))?.retencoes[0]?.guia?.documento).toBe(
      "DARF 3208",
    );
    expect((await linha(semNat?.id))?.retencoes[0]?.guia?.documento).toBe(
      "DARF 0588",
    );
    // IRRF under R$ 10 waits for the next DARF of its own code.
    const [pequeno] = await call<Titulo[]>(p.criar, {
      descricao: "Factoring pequeno",
      pessoaId: oficina.id,
      valor: 500_00,
      vencimento: "2027-07-05",
      naturezaRendimento: "15047",
      retencoes: [{ tributo: "irrf", aliquota: 150 }],
    });
    expect((await linha(pequeno?.id))?.retencoes[0]).toMatchObject({
      darf: "5944",
      guia: null,
    });

    // The category's latest is 13002 (rent, PF): a new PJ supplier skips it
    // and gets the latest PJ code of the category.
    const novaPj = await nova("Nova PJ", "60701490000185");
    expect(
      await call(p.sugerirNatureza, {
        pessoaId: novaPj.id,
        contaId: categoria.id,
      }),
    ).toEqual({ codigo: "15044", origem: "categoria" });
    expect(await call(p.sugerirNatureza, { contaId: categoria.id })).toEqual({
      codigo: "13002",
      origem: "categoria",
    });

    // Paid without a natureza: the Reinf lists it, and it is fixed there.
    await call(p.pagar, {
      ids: [manut?.id, semNat?.id],
      contaFinanceiraId: conta.id,
      data: "2027-07-15",
    });
    const jul = await call<{
      corrigir: { id: string; natRend: string | null; pf: boolean }[];
    }>(f().reinf, { mes: "2027-07" });
    expect(jul.corrigir).toEqual([
      expect.objectContaining({ id: semNat?.id, natRend: null, pf: true }),
    ]);
    await expect(
      call(p.corrigirNatureza, { id: semNat?.id, naturezaRendimento: "15014" }),
    ).rejects.toThrow(/pessoa jurídica/);
    await expect(
      call(p.corrigirNatureza, { id: pfCsrf?.id, naturezaRendimento: "13002" }),
    ).rejects.toThrow(/nem CSRF/);
    await expect(
      call(
        p.corrigirNatureza,
        { id: semNat?.id, naturezaRendimento: "13002" },
        outra,
      ),
    ).rejects.toThrow();
    const corrigido = await call<Titulo>(p.corrigirNatureza, {
      id: semNat?.id,
      naturezaRendimento: "13002",
    });
    expect(corrigido.naturezaRendimento).toBe("13002");
    // Its open IRRF guide follows: 0588 becomes 3208.
    expect((await linha(semNat?.id))?.retencoes[0]?.guia?.documento).toBe(
      "DARF 3208",
    );
    const depois = await call<{ corrigir: unknown[]; avisos: string[] }>(
      f().reinf,
      { mes: "2027-07" },
    );
    expect(depois.corrigir).toEqual([]);
    expect(depois.avisos).toEqual([]);
    const xmls = unzip(
      new Uint8Array(
        await (
          await call<File>(f().reinfArquivo, { mes: "2027-07" })
        ).arrayBuffer(),
      ),
    );
    expect(xmls["R-4020-12345678000195.xml"]).toContain(
      "<natRend>15044</natRend>",
    );
    expect(xmls["R-4010-39053344705.xml"]).toContain(
      "<natRend>13002</natRend>",
    );
    const logs = await mod.db
      .select({ action: mod.auditLog.action, data: mod.auditLog.data })
      .from(mod.auditLog)
      .where(mod.eq(mod.auditLog.organizationId, orgId));
    expect(
      logs.filter((l) => l.action === "corrigir-natureza").map((l) => l.data),
    ).toEqual([{ descricao: "Autônomo julho", antes: null, depois: "13002" }]);
  });

  test("a company without regime or CNPJ is asked for them, not guessed", async () => {
    const sem = await mod.signUp(`s${run}@teste.dev`);
    const org = await mod.auth.api.createOrganization({
      headers: sem,
      body: { name: `s-${run}`, slug: `s-${run}` } as never,
    });
    const pedir = /Informe o regime tributário em Dados da empresa/;
    await expect(call(f().reinf, { mes: "2027-03" }, sem)).rejects.toThrow(
      pedir,
    );
    await expect(
      call(f().sped, { mes: "2027-03", arquivo: "contribuicoes" }, sem),
    ).rejects.toThrow(pedir);
    // A regime alone is not enough: the files carry the CNPJ.
    await mod.auth.api.updateOrganization({
      headers: sem,
      body: {
        organizationId: org?.id,
        data: { regimeTributario: "presumido" },
      },
    });
    await expect(call(f().reinf, { mes: "2027-03" }, sem)).rejects.toThrow(
      /Informe o CNPJ em Dados da empresa/,
    );
  });

  test("another company sees none of it", async () => {
    const res = await call<Resumo>(f().reinf, { mes: "2027-03" }, outra);
    expect(res).toEqual({
      eventos: [],
      pendencias: [],
      avisos: [],
      corrigir: [],
    });
    await expect(
      call(f().reinfArquivo, { mes: "2027-03" }, outra),
    ).rejects.toThrow(/Nenhuma retenção/);
  });
});
