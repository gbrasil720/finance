import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  type EmpresaReinf,
  gerarReinf,
  type PagamentoReinf,
  type ServicoReinf,
  vl,
} from "./reinf";

const empresa: EmpresaReinf = {
  cnpj: "11222333000181",
  regime: "presumido",
  contadorNome: "Ana & Filhos <Contábil>",
  contadorCpf: "52998224725",
  contadorEmail: "ana@contab.dev",
};
const PJ = "99888777000100";
const PF = "52998224725";
const agora = new Date("2027-04-02T12:34:56Z");

const pgto = (o: Partial<PagamentoReinf>): PagamentoReinf => ({
  titulo: "Consultoria",
  documento: PJ,
  data: "2027-03-05",
  bruto: 10_000_00,
  irrf: { base: 10_000_00, valor: 150_00 },
  csrf: { base: 10_000_00, valor: 465_00 },
  ...o,
});
const serv = (o: Partial<ServicoReinf>): ServicoReinf => ({
  lado: "tomado",
  titulo: "Limpeza",
  documento: PJ,
  nota: "NF 123",
  emissao: "2027-03-01",
  bruto: 10_000_00,
  base: 6_000_00,
  valor: 660_00,
  aliquota: 1100,
  ...o,
});
const gerar = (
  e: EmpresaReinf,
  mes: string,
  pagamentos: PagamentoReinf[],
  servicos: ServicoReinf[],
  agora: Date,
) => gerarReinf({ empresa: e, mes, pagamentos, servicos, agora });
/** Text of each `<tag>` in `xml`, in order. */
const tags = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map(
    (m) => m[1],
  );

describe("EFD-Reinf", () => {
  test("decimal format of the leiaute", () => {
    expect(vl(0)).toBe("0,00");
    expect(vl(5)).toBe("0,05");
    expect(vl(123456)).toBe("1234,56");
  });

  test("nothing withheld: no file at all", () => {
    expect(gerar(empresa, "2027-03", [], [], agora)).toEqual({
      eventos: [],
      pendencias: [],
      avisos: [],
      corrigir: [],
    });
  });

  test("R-4020: one event per PJ, one infoPgto per payment, CSRF aggregated", () => {
    const { eventos } = gerar(
      empresa,
      "2027-03",
      [
        pgto({}),
        pgto({
          data: "2027-03-01",
          bruto: 500_00,
          irrf: { base: 500_00, valor: 7_50 },
          csrf: null,
        }),
      ],
      [],
      agora,
    );
    expect(eventos.map((e) => e.arquivo)).toEqual([
      "R-1000.xml",
      `R-4020-${PJ}.xml`,
      "R-4099.xml",
    ]);
    const e = eventos[1];
    expect(e).toMatchObject({
      contraparte: PJ,
      documentos: 2,
      bruto: 10_500_00,
      irrf: 157_50,
      csrf: 465_00,
    });
    const xml = e?.xml ?? "";
    expect(xml).toContain(
      'xmlns="http://www.reinf.esocial.gov.br/schemas/evt4020PagtoBeneficiarioPJ/v2_01_02"',
    );
    // ID + tpInsc + CNPJ root padded to 14 + timestamp + sequence: 36 chars.
    expect(xml).toContain('id="ID1112223330000002027040212345600002"');
    expect(tags(xml, "perApur")).toEqual(["2027-03"]);
    expect(tags(xml, "nrInsc")).toEqual(["11222333"]);
    expect(tags(xml, "cnpjBenef")).toEqual([PJ]);
    expect(tags(xml, "natRend")).toEqual(["15099"]);
    // Sorted by payment date; the fato gerador is the payment.
    expect(tags(xml, "dtFG")).toEqual(["2027-03-01", "2027-03-05"]);
    expect(tags(xml, "vlrBruto")).toEqual(["500,00", "10000,00"]);
    expect(tags(xml, "vlrIR")).toEqual(["7,50", "150,00"]);
    expect(tags(xml, "vlrAgreg")).toEqual(["465,00"]);
    expect(xml).not.toContain("Signature");
  });

  test("R-4010: PF gets IRRF only, CSRF left out with a warning", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [pgto({ documento: PF, titulo: "Autônomo" })],
      [],
      agora,
    );
    expect(r.avisos).toEqual([
      'CSRF de "Autônomo" ficou de fora: só se retém de pessoa jurídica',
      'Sem natureza do rendimento, foi a padrão (15099 para PJ, 10002 para PF): "Autônomo"',
    ]);
    const xml = r.eventos.find((e) => e.evento === "R-4010")?.xml ?? "";
    expect(tags(xml, "cpfBenef")).toEqual([PF]);
    expect(tags(xml, "natRend")).toEqual(["10002"]);
    expect(tags(xml, "vlrRendBruto")).toEqual(["10000,00"]);
    expect(tags(xml, "vlrRendTrib")).toEqual(["10000,00"]);
    expect(tags(xml, "vlrIR")).toEqual(["150,00"]);
    expect(r.eventos.find((e) => e.evento === "R-4010")?.csrf).toBe(0);
  });

  test("R-2010/R-2020 by other party, R-2099 flags which ones went", () => {
    const outro = "11444777000161";
    const { eventos } = gerar(
      empresa,
      "2027-03",
      [],
      [
        serv({}),
        serv({ nota: "124", bruto: 1_000_00, base: 1_000_00, valor: 110_00 }),
        serv({ lado: "prestado", documento: outro, nota: "77" }),
      ],
      agora,
    );
    expect(eventos.map((e) => e.arquivo)).toEqual([
      "R-1000.xml",
      `R-2010-${PJ}.xml`,
      `R-2020-${outro}.xml`,
      "R-2099.xml",
    ]);
    const tom = eventos[1]?.xml ?? "";
    expect(tags(tom, "cnpjPrestador")).toEqual([PJ]);
    expect(tags(tom, "vlrTotalBruto")).toEqual(["11000,00"]);
    expect(tags(tom, "vlrTotalBaseRet")).toEqual(["7000,00"]);
    expect(tags(tom, "vlrTotalRetPrinc")).toEqual(["770,00"]);
    expect(tags(tom, "numDocto")).toEqual(["123", "124"]);
    expect(tags(tom, "serie")).toEqual(["0", "0"]);
    expect(tags(tom, "tpServico")).toEqual(["100000001", "100000001"]);
    expect(tags(tom, "indCPRB")).toEqual(["0"]);
    expect(eventos[1]?.inss).toBe(770_00);
    expect(tags(eventos[2]?.xml ?? "", "nrInscTomador")).toEqual([outro]);
    const fech = eventos[3]?.xml ?? "";
    expect(tags(fech, "evtServTm")).toEqual(["S"]);
    expect(tags(fech, "evtServPr")).toEqual(["S"]);
    expect(tags(fech, "evtCPRB")).toEqual(["N"]);
    // No R-4000 movement: no R-4099.
    expect(eventos.some((e) => e.evento === "R-4099")).toBe(false);
  });

  test("tpAmb: production restrita unless asked; receipts rectify", () => {
    const r = gerarReinf({
      empresa,
      mes: "2027-03",
      pagamentos: [pgto({})],
      servicos: [],
      agora,
    });
    expect(r.eventos.every((e) => tags(e.xml, "tpAmb")[0] === "2")).toBe(true);
    expect(tags(r.eventos[1]?.xml ?? "", "indRetif")).toEqual(["1"]);
    const recibo = "1-00-1234-5678-9";
    const ret = gerarReinf({
      empresa,
      mes: "2027-03",
      pagamentos: [pgto({})],
      servicos: [],
      agora,
      ambiente: 1,
      recibos: { [`R-4020-${PJ}.xml`]: recibo },
    });
    const xml = ret.eventos[1]?.xml ?? "";
    expect(tags(xml, "tpAmb")).toEqual(["1"]);
    expect(xml).toContain(
      `<indRetif>2</indRetif><nrRecibo>${recibo}</nrRecibo><perApur>2027-03</perApur>`,
    );
    // Closing events are never rectified.
    expect(tags(ret.eventos[2]?.xml ?? "", "indRetif")).toEqual([]);
    expect(
      gerarReinf({
        empresa,
        mes: "2027-03",
        pagamentos: [pgto({})],
        servicos: [],
        agora,
        recibos: { "R-4020.xml": "x" },
      }).pendencias,
    ).toEqual(["Recibo inválido para R-4020.xml: x"]);
  });

  test("same day to the same PJ: one infoPgto; waived CSRF keeps its base", () => {
    const { eventos } = gerar(
      empresa,
      "2027-03",
      [
        pgto({}),
        pgto({
          bruto: 200_00,
          irrf: { base: 200_00, valor: 3_00 },
          csrf: { base: 200_00, valor: 0 },
        }),
        pgto({
          data: "2027-03-20",
          bruto: 150_00,
          irrf: null,
          csrf: { base: 150_00, valor: 0 },
        }),
      ],
      [],
      agora,
    );
    const xml = eventos[1]?.xml ?? "";
    expect(tags(xml, "dtFG")).toEqual(["2027-03-05", "2027-03-20"]);
    expect(tags(xml, "vlrBruto")).toEqual(["10200,00", "150,00"]);
    expect(tags(xml, "vlrIR")).toEqual(["153,00"]);
    expect(tags(xml, "vlrBaseAgreg")).toEqual(["10200,00", "150,00"]);
    expect(tags(xml, "vlrAgreg")).toEqual(["465,00"]);
    expect(eventos[1]?.documentos).toBe(3);
  });

  test("INSS: CPF goes to the eSocial, CPRB at 3,5%, competência required", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [],
      [
        serv({ aliquota: 350, base: 10_000_00, valor: 350_00 }),
        serv({ documento: PF, titulo: "Autônomo" }),
      ],
      agora,
    );
    expect(r.avisos).toEqual([
      'INSS de "Autônomo" (pessoa física) vai pelo eSocial, não pela Reinf',
    ]);
    expect(r.eventos.map((e) => e.evento)).toEqual([
      "R-1000",
      "R-2010",
      "R-2099",
    ]);
    expect(tags(r.eventos[1]?.xml ?? "", "indCPRB")).toEqual(["1"]);
    expect(
      gerar(empresa, "2027-03", [], [serv({ emissao: null })], agora)
        .pendencias,
    ).toEqual(['Informe a competência (mês da nota) de "Limpeza"']);
  });

  test("R-1000 from the company: class by regime, contact escaped", () => {
    const simples = gerar(
      { ...empresa, regime: "simples" },
      "2027-03",
      [pgto({})],
      [],
      agora,
    ).eventos[0]?.xml;
    expect(tags(simples ?? "", "classTrib")).toEqual(["01"]);
    expect(tags(simples ?? "", "indEscrituracao")).toEqual(["0"]);
    const xml =
      gerar(empresa, "2027-03", [pgto({})], [], agora).eventos[0]?.xml ?? "";
    expect(tags(xml, "classTrib")).toEqual(["99"]);
    expect(tags(xml, "iniValid")).toEqual(["2027-03"]);
    expect(xml).toContain(
      "<nmCtt>Ana &amp; Filhos &lt;Contábil&gt;</nmCtt><cpfCtt>52998224725</cpfCtt>",
    );
  });

  test("pendências block the file and say what to fix", () => {
    const r = gerar(
      { ...empresa, contadorCpf: null },
      "2027-03",
      [pgto({ documento: null })],
      [serv({ documento: "123", nota: null })],
      agora,
    );
    expect(r.eventos).toEqual([]);
    expect(r.pendencias).toEqual([
      "Complete o cadastro da empresa: nome e CPF do contador (contato do R-1000)",
      'Informe o CPF/CNPJ do favorecido de "Consultoria"',
      'Informe o CNPJ do prestador de "Limpeza"',
      'Informe o número da nota no documento de "Limpeza"',
    ]);
  });
});

describe("EFD-Reinf com CNPJ alfanumérico (NT 03/2026)", () => {
  const ALFA = "12ABC34501DE35";
  const FORN = "A1B2C3D4000193";
  const { eventos, pendencias } = gerar(
    { ...empresa, cnpj: ALFA },
    "2027-03",
    [pgto({ documento: "a1.b2c.3d4/0001-93" })],
    [serv({ documento: "A1.B2C.3D4/0001-93" })],
    agora,
  );

  test("root, establishment and counterpart keep their letters", () => {
    expect(pendencias).toEqual([]);
    expect(eventos.map((e) => e.arquivo)).toEqual([
      "R-1000.xml",
      `R-2010-${FORN}.xml`,
      "R-2099.xml",
      `R-4020-${FORN}.xml`,
      "R-4099.xml",
    ]);
    const xml = eventos.map((e) => e.xml).join("");
    expect(new Set(tags(xml, "nrInsc"))).toEqual(new Set(["12ABC345"]));
    expect(new Set(tags(xml, "nrInscEstab"))).toEqual(new Set([ALFA]));
    expect(tags(xml, "cnpjPrestador")).toEqual([FORN]);
    expect(tags(xml, "cnpjBenef")).toEqual([FORN]);
  });

  test("event Id: alphanumeric root, zero-filled to 14 (Manual 2.8, 2.5)", () => {
    for (const e of eventos)
      expect(e.xml).toMatch(/ id="ID112ABC345000000\d{19}"/);
  });

  test("a CNPJ with a wrong check digit is a pending item", () => {
    const r = gerar(
      { ...empresa, cnpj: ALFA },
      "2027-03",
      [pgto({ documento: "A1B2C3D4000194" })],
      [],
      agora,
    );
    expect(r.pendencias).toEqual([
      'Informe o CPF/CNPJ do favorecido de "Consultoria"',
    ]);
  });
});

describe("EFD-Reinf: natureza do rendimento", () => {
  const xsd = {
    "R-4010": "R-4010-evt4010PagtoBeneficiarioPF-v2_01_02.xsd",
    "R-4020": "R-4020-evt4020PagtoBeneficiarioPJ-v2_01_02.xsd",
  } as const;
  const temXmllint =
    spawnSync("xmllint", ["--version"], { stdio: "ignore" }).status === 0;
  /** Validates against the official XSD, with an empty <Signature/>. */
  const validar = (evento: keyof typeof xsd, xml: string) => {
    const assinado = xml.replace(
      "</Reinf>",
      '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"/></Reinf>',
    );
    const r = spawnSync(
      "xmllint",
      [
        "--noout",
        "--schema",
        fileURLToPath(new URL(`./reinf-xsd/${xsd[evento]}`, import.meta.url)),
        "-",
      ],
      { input: assinado, encoding: "utf8" },
    );
    return r.status === 0 ? "" : r.stderr;
  };

  test("R-4020: one idePgto per natureza, the título's own code", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [
        pgto({
          natRend: "15043",
          irrf: { base: 10_000_00, valor: 100_00, aliquota: 100 },
        }),
        pgto({
          data: "2027-03-09",
          natRend: "15043",
          irrf: { base: 2_000_00, valor: 20_00, aliquota: 100 },
          csrf: null,
          bruto: 2_000_00,
        }),
        pgto({
          data: "2027-03-02",
          natRend: "15014",
          irrf: { base: 1_000_00, valor: 15_00, aliquota: 150 },
          csrf: null,
          bruto: 1_000_00,
        }),
      ],
      [],
      agora,
    );
    expect(r.pendencias).toEqual([]);
    expect(r.avisos).toEqual([]);
    const xml = r.eventos.find((e) => e.evento === "R-4020")?.xml ?? "";
    expect(tags(xml, "natRend")).toEqual(["15014", "15043"]);
    expect(xml.match(/<idePgto>/g)).toHaveLength(2);
    expect(tags(xml, "dtFG")).toEqual([
      "2027-03-02",
      "2027-03-05",
      "2027-03-09",
    ]);
  });

  test("R-4010: rent to a PF goes as 13002", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [pgto({ documento: PF, csrf: null, natRend: "13002" })],
      [],
      agora,
    );
    expect(r.avisos).toEqual([]);
    const xml = r.eventos.find((e) => e.evento === "R-4010")?.xml ?? "";
    expect(tags(xml, "natRend")).toEqual(["13002"]);
  });

  test("no natureza: the default, with a warning naming the títulos", () => {
    const r = gerar(empresa, "2027-03", [pgto({})], [], agora);
    expect(r.avisos).toEqual([
      'Sem natureza do rendimento, foi a padrão (15099 para PJ, 10002 para PF): "Consultoria"',
    ]);
    const xml = r.eventos.find((e) => e.evento === "R-4020")?.xml ?? "";
    expect(tags(xml, "natRend")).toEqual(["15099"]);
  });

  test("IRRF rate off the código de receita: warning, file still goes", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [
        pgto({
          titulo: "Vigilância",
          natRend: "15045",
          irrf: { base: 10_000_00, valor: 150_00, aliquota: 150 },
        }),
      ],
      [],
      agora,
    );
    expect(r.pendencias).toEqual([]);
    expect(r.avisos).toEqual([
      '"Vigilância": 15045 (DARF 1708) retém IRRF de 1,00%, mas a alíquota aplicada foi 1,50%',
    ]);
    expect(r.eventos).toHaveLength(3);
  });

  test("PJ with CSRF only goes with its natureza (15044, no IRRF)", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [pgto({ titulo: "Manutenção", natRend: "15044", irrf: null })],
      [],
      agora,
    );
    expect(r.pendencias).toEqual([]);
    expect(r.avisos).toEqual([]);
    const xml = r.eventos.find((e) => e.evento === "R-4020")?.xml ?? "";
    expect(tags(xml, "natRend")).toEqual(["15044"]);
    expect(tags(xml, "vlrAgreg")).toEqual(["465,00"]);
    expect(xml).not.toContain("<vlrIR>");
    if (temXmllint) expect(validar("R-4020", xml)).toBe("");
  });

  test("CSRF on a natureza with no agregado blocks (15001)", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [pgto({ id: "t1", titulo: "Cooperativa", natRend: "15001" })],
      [],
      agora,
    );
    expect(r.eventos).toEqual([]);
    expect(r.pendencias).toEqual([
      'Natureza 15001 de "Cooperativa" não tem CSRF no Anexo I: troque a natureza ou tire a CSRF',
    ]);
    expect(r.corrigir).toEqual([
      {
        id: "t1",
        titulo: "Cooperativa",
        natRend: "15001",
        pf: false,
        motivo: r.pendencias[0],
      },
    ]);
  });

  test("lists what to fix: no natureza and a diverging rate", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [
        pgto({ id: "a", titulo: "Sem", csrf: null }),
        pgto({
          id: "b",
          titulo: "Vigia",
          natRend: "15045",
          irrf: { base: 10_000_00, valor: 150_00, aliquota: 150 },
        }),
        pgto({ id: "c", titulo: "Certo", natRend: "15014" }),
      ],
      [],
      agora,
    );
    expect(r.corrigir).toEqual([
      {
        id: "a",
        titulo: "Sem",
        natRend: null,
        pf: false,
        motivo: "Sem natureza: foi a padrão",
      },
      {
        id: "b",
        titulo: "Vigia",
        natRend: "15045",
        pf: false,
        motivo:
          "15045 (DARF 1708) retém IRRF de 1,00%, mas a alíquota aplicada foi 1,50%",
      },
    ]);
  });

  test("a PJ natureza paid to a PF blocks: the Reinf would reject it", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [pgto({ documento: PF, csrf: null, natRend: "15014" })],
      [],
      agora,
    );
    expect(r.eventos).toEqual([]);
    expect(r.pendencias).toEqual([
      'Natureza 15014 de "Consultoria" é para pessoa jurídica: troque a natureza ou o favorecido',
    ]);
  });

  test.skipIf(!temXmllint)("R-4010 and R-4020 pass the official XSD", () => {
    const r = gerar(
      empresa,
      "2027-03",
      [
        pgto({ natRend: "15004" }),
        pgto({
          natRend: "15046",
          data: "2027-03-10",
          irrf: { base: 5_000_00, valor: 50_00, aliquota: 100 },
        }),
        pgto({ documento: PF, csrf: null, natRend: "10002" }),
        pgto({
          documento: PF,
          csrf: null,
          natRend: "13002",
          data: "2027-03-20",
        }),
      ],
      [],
      agora,
    );
    const pj = r.eventos.find((e) => e.evento === "R-4020");
    const pf = r.eventos.find((e) => e.evento === "R-4010");
    expect(tags(pj?.xml ?? "", "natRend")).toEqual(["15004", "15046"]);
    expect(tags(pf?.xml ?? "", "natRend")).toEqual(["10002", "13002"]);
    expect(validar("R-4020", pj?.xml ?? "")).toBe("");
    expect(validar("R-4010", pf?.xml ?? "")).toBe("");
    // The check bites: a natureza with letters fails the XSD.
    expect(
      validar("R-4020", (pj?.xml ?? "").replace("15004", "15O04")),
    ).not.toBe("");
  });
});
