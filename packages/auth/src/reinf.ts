// EFD-Reinf events (leiaute 2.1.2, schemas v2_01_02) for one competência,
// from the withholdings recorded on contas a pagar e a receber. IN RFB
// 2.043/2021 and the Manual de Orientação do Usuário da EFD-Reinf.
// Out of scope: signature and transmission. Each event goes out unsigned, for
// the accountant to sign with the company's A1 certificate and transmit.

import { isValidCnpj, isValidCpf, type RegimeTributario } from "./cnpj";

export const eventosReinf = [
  "R-1000",
  "R-2010",
  "R-2020",
  "R-2099",
  "R-4010",
  "R-4020",
  "R-4099",
] as const;
export type EventoReinf = (typeof eventosReinf)[number];

export const nomesEventoReinf: Record<EventoReinf, string> = {
  "R-1000": "Informações do contribuinte",
  "R-2010": "INSS retido em serviços tomados",
  "R-2020": "INSS retido em serviços prestados",
  "R-2099": "Fechamento da série R-2000",
  "R-4010": "Pagamentos a pessoa física",
  "R-4020": "Pagamentos a pessoa jurídica",
  "R-4099": "Fechamento da série R-4000",
};

const schemas: Record<EventoReinf, [schema: string, tag: string]> = {
  "R-1000": ["evtInfoContribuinte", "evtInfoContri"],
  "R-2010": ["evtTomadorServicos", "evtServTom"],
  "R-2020": ["evtPrestadorServicos", "evtServPrest"],
  "R-2099": ["evtFechamento", "evtFechaEvPer"],
  "R-4010": ["evt4010PagtoBeneficiarioPF", "evtRetPF"],
  "R-4020": ["evt4020PagtoBeneficiarioPJ", "evtRetPJ"],
  "R-4099": ["evt4099FechamentoDirf", "evtFech"],
};

/**
 * Natureza do rendimento (Tabela 01 of the leiautes; Anexo I of the manual).
 * The título does not record it, so every payment gets the usual one:
 * 10002 (trabalho sem vínculo, DARF 0588) to a PF and 15099 (demais serviços
 * técnicos e administrativos: IRRF 1708 + CSRF 5952) to a PJ.
 * ponytail: one fixed code per kind of beneficiary; the accountant fixes the
 * XML for other services (15043 limpeza, 15045 vigilância...) until the
 * título carries its own code.
 */
export const NAT_REND_PF = "10002";
export const NAT_REND_PJ = "15099";

/**
 * Tipo de serviço for the INSS withheld (Tabela 06: cessão de mão de obra e
 * empreitada). ponytail: fixed 100000001 (limpeza, conservação ou zeladoria);
 * the accountant changes it in the XML for any other service.
 */
export const TIPO_SERVICO = "100000001";

/** Defaults the accountant must confirm before signing. */
export const avisosReinf = [
  `Natureza do rendimento padrão: ${NAT_REND_PJ} para PJ e ${NAT_REND_PF} para PF.`,
  `Tipo de serviço do INSS padrão: ${TIPO_SERVICO} (limpeza, conservação ou zeladoria).`,
  "R-4010/R-4020 usam a data do pagamento como fato gerador; se o crédito contábil veio antes, ajuste a data.",
  "R-1000 só precisa ir uma vez, na primeira entrega ou quando o cadastro mudar.",
];

export type EmpresaReinf = {
  cnpj: string;
  regime: RegimeTributario;
  contadorNome: string | null;
  contadorCpf: string | null;
  contadorEmail: string | null;
};

/** A paid conta a pagar with IRRF and/or CSRF withheld (series R-4000). */
export type PagamentoReinf = {
  titulo: string; // description, for messages
  documento: string | null; // beneficiary's CPF/CNPJ
  data: string; // payment date, YYYY-MM-DD
  bruto: number; // centavos, before withholdings
  irrf: { base: number; valor: number } | null;
  csrf: { base: number; valor: number } | null;
};

/** A service with INSS withheld (series R-2000). */
export type ServicoReinf = {
  lado: "tomado" | "prestado";
  titulo: string;
  documento: string | null; // the other party's CNPJ
  nota: string | null; // invoice number
  emissao: string; // YYYY-MM-DD
  bruto: number;
  base: number;
  valor: number;
};

export type ResumoEvento = {
  evento: EventoReinf;
  arquivo: string;
  contraparte: string | null;
  documentos: number;
  bruto: number;
  irrf: number;
  csrf: number;
  inss: number;
};

// --- formatting -------------------------------------------------------------

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c] as string,
  );
/** Centavos as "1234,56", the leiaute's decimal format. */
export const vl = (c: number) => {
  const s = c.toString().padStart(3, "0");
  return `${s.slice(0, -2)},${s.slice(-2)}`;
};
const digitos = (s: string | null) => (s ?? "").replace(/\D/g, "");

/** <tag>value</tag> for each pair; null/undefined pairs are left out. */
const x = (campos: [string, string | number | null | undefined][]) =>
  campos
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => `<${k}>${v}</${k}>`)
    .join("");

/** Groups `itens` by key, keeping first-seen order. */
function agrupar<T>(itens: T[], chave: (i: T) => string) {
  const m = new Map<string, T[]>();
  for (const i of itens) m.set(chave(i), [...(m.get(chave(i)) ?? []), i]);
  return m;
}
const soma = <T>(itens: T[], f: (i: T) => number) =>
  itens.reduce((s, i) => s + f(i), 0);

/**
 * The month's events, each as an unsigned XML. Only events with movement
 * are generated, plus R-1000 and the closing of each series that has any.
 * `pendencias` lists what blocks the file (fix the records, then generate
 * again); when there is any, no event is returned.
 */
export function gerarReinf(
  empresa: EmpresaReinf,
  mes: string,
  pagamentos: PagamentoReinf[],
  servicos: ServicoReinf[],
  agora: Date,
) {
  const pendencias: string[] = [];
  const avisos: string[] = [];
  const movimento = pagamentos.length > 0 || servicos.length > 0;
  if (
    movimento &&
    (!empresa.contadorNome || !isValidCpf(empresa.contadorCpf ?? ""))
  )
    pendencias.push(
      "Complete o cadastro da empresa: nome e CPF do contador (contato do R-1000)",
    );

  const pf: PagamentoReinf[] = [];
  const pj: PagamentoReinf[] = [];
  for (const p of pagamentos) {
    const doc = digitos(p.documento);
    if (doc.length === 11 && isValidCpf(doc)) {
      // CSRF (Lei 10.833/2003, art. 30) is withheld from PJ only.
      if (p.csrf)
        avisos.push(
          `CSRF de "${p.titulo}" ficou de fora: só se retém de pessoa jurídica`,
        );
      if (p.irrf) pf.push({ ...p, documento: doc, csrf: null });
    } else if (doc.length === 14 && isValidCnpj(doc)) {
      pj.push({ ...p, documento: doc });
    } else {
      pendencias.push(`Informe o CPF/CNPJ do favorecido de "${p.titulo}"`);
    }
  }
  for (const s of servicos) {
    const doc = digitos(s.documento);
    if (doc.length !== 14 || !isValidCnpj(doc))
      pendencias.push(
        `Informe o CNPJ do ${s.lado === "tomado" ? "prestador" : "tomador"} de "${s.titulo}"`,
      );
    const nota = digitos(s.nota);
    if (!nota || nota.length > 15)
      pendencias.push(`Informe o número da nota no documento de "${s.titulo}"`);
  }
  if (pendencias.length) return { eventos: [], pendencias, avisos };

  const raiz = empresa.cnpj.slice(0, 8);
  const stamp = agora.toISOString().replace(/\D/g, "").slice(0, 14);
  let seq = 0;
  const eventos: (ResumoEvento & { xml: string })[] = [];

  const ideEvento = (retificavel: boolean, periodo: boolean) =>
    `<ideEvento>${x([
      ["indRetif", retificavel ? 1 : null],
      ["perApur", periodo ? mes : null],
      ["tpAmb", 1],
      ["procEmi", 1],
      ["verProc", "Konto-1.0"],
    ])}</ideEvento>`;
  const ideContri = `<ideContri>${x([
    ["tpInsc", 1],
    ["nrInsc", raiz],
  ])}</ideContri>`;
  const respInf = `<ideRespInf>${x([
    ["nmResp", esc((empresa.contadorNome ?? "").slice(0, 70))],
    ["cpfResp", digitos(empresa.contadorCpf)],
    [
      "email",
      empresa.contadorEmail && empresa.contadorEmail.length <= 60
        ? esc(empresa.contadorEmail)
        : null,
    ],
  ])}</ideRespInf>`;

  const add = (
    evento: EventoReinf,
    corpo: string,
    resumo: Omit<ResumoEvento, "evento" | "arquivo">,
  ) => {
    const [schema, tag] = schemas[evento];
    // ID + tpInsc + nrInsc in 14 digits + AAAAMMDDHHMMSS + sequence (5).
    const id = `ID1${raiz}000000${stamp}${String(++seq).padStart(5, "0")}`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?><Reinf xmlns="http://www.reinf.esocial.gov.br/schemas/${schema}/v2_01_02"><${tag} id="${id}">${corpo}</${tag}></Reinf>`;
    const arquivo = `${evento}${resumo.contraparte ? `-${resumo.contraparte}` : ""}.xml`;
    eventos.push({ evento, arquivo, ...resumo, xml });
  };
  const vazio = {
    contraparte: null,
    documentos: 0,
    bruto: 0,
    irrf: 0,
    csrf: 0,
    inss: 0,
  };

  // R-1000. Tabela 08: 99 pessoas jurídicas em geral, 01 Simples Nacional,
  // 04 MEI. indEscrituracao 1 = keeps the ECD.
  // ponytail: Simples in Anexo IV (CPP not substituted) is 03, and a
  // Presumido that keeps only the livro caixa is indEscrituracao 0.
  const classTrib =
    empresa.regime === "simples"
      ? "01"
      : empresa.regime === "mei"
        ? "04"
        : "99";
  const ecd = empresa.regime === "real" || empresa.regime === "presumido";
  add(
    "R-1000",
    `${ideEvento(false, false)}${ideContri}<infoContri><inclusao><idePeriodo><iniValid>${mes}</iniValid></idePeriodo><infoCadastro>${x(
      [
        ["classTrib", classTrib],
        ["indEscrituracao", ecd ? 1 : 0],
        ["indDesoneracao", 0],
        ["indAcordoIsenMulta", 0],
        ["indSitPJ", 0],
      ],
    )}<contato>${x([
      ["nmCtt", esc((empresa.contadorNome ?? "").slice(0, 70))],
      ["cpfCtt", digitos(empresa.contadorCpf)],
      [
        "email",
        empresa.contadorEmail && empresa.contadorEmail.length <= 60
          ? esc(empresa.contadorEmail)
          : null,
      ],
    ])}</contato></infoCadastro></inclusao></infoContri>`,
    vazio,
  );

  // R-2010/R-2020: INSS withheld on labour hire (Lei 8.212/1991, art. 31).
  // One event per other party; one <nfs> per invoice. Serie 0 = none.
  const nfs = (lista: ServicoReinf[]) =>
    lista
      .map(
        (s) =>
          `<nfs>${x([
            ["serie", 0],
            ["numDocto", digitos(s.nota)],
            ["dtEmissaoNF", s.emissao],
            ["vlrBruto", vl(s.bruto)],
          ])}<infoTpServ>${x([
            ["tpServico", TIPO_SERVICO],
            ["vlrBaseRet", vl(s.base)],
            ["vlrRetencao", vl(s.valor)],
          ])}</infoTpServ></nfs>`,
      )
      .join("");
  const totais = (lista: ServicoReinf[]) =>
    x([
      ["vlrTotalBruto", vl(soma(lista, (s) => s.bruto))],
      ["vlrTotalBaseRet", vl(soma(lista, (s) => s.base))],
      ["vlrTotalRetPrinc", vl(soma(lista, (s) => s.valor))],
    ]);
  const resumoServ = (doc: string, lista: ServicoReinf[]) => ({
    contraparte: doc,
    documentos: lista.length,
    bruto: soma(lista, (s) => s.bruto),
    irrf: 0,
    csrf: 0,
    inss: soma(lista, (s) => s.valor),
  });
  const porParte = (lado: ServicoReinf["lado"]) =>
    agrupar(
      servicos.filter((s) => s.lado === lado),
      (s) => digitos(s.documento),
    );
  const tomados = porParte("tomado");
  for (const [doc, lista] of tomados)
    add(
      "R-2010",
      `${ideEvento(true, true)}${ideContri}<infoServTom><ideEstabObra>${x([
        ["tpInscEstab", 1],
        ["nrInscEstab", empresa.cnpj],
        ["indObra", 0],
      ])}<idePrestServ>${x([["cnpjPrestador", doc]])}${totais(lista)}${x([
        ["indCPRB", 0],
      ])}${nfs(lista)}</idePrestServ></ideEstabObra></infoServTom>`,
      resumoServ(doc, lista),
    );
  const prestados = porParte("prestado");
  for (const [doc, lista] of prestados)
    add(
      "R-2020",
      `${ideEvento(true, true)}${ideContri}<infoServPrest><ideEstabPrest>${x([
        ["tpInscEstabPrest", 1],
        ["nrInscEstabPrest", empresa.cnpj],
      ])}<ideTomador>${x([
        ["tpInscTomador", 1],
        ["nrInscTomador", doc],
        ["indObra", 0],
      ])}${totais(lista)}${nfs(lista)}</ideTomador></ideEstabPrest></infoServPrest>`,
      resumoServ(doc, lista),
    );
  if (tomados.size || prestados.size)
    add(
      "R-2099",
      `${ideEvento(false, true)}${ideContri}${respInf}<infoFech>${x([
        ["evtServTm", tomados.size ? "S" : "N"],
        ["evtServPr", prestados.size ? "S" : "N"],
        ["evtAssDespRec", "N"],
        ["evtAssDespRep", "N"],
        ["evtComProd", "N"],
        ["evtCPRB", "N"],
        ["evtAquis", "N"],
      ])}</infoFech>`,
      vazio,
    );

  // R-4010/R-4020: one event per beneficiary, one <infoPgto> per payment.
  // The fato gerador is the payment (IN RFB 2.043/2021, art. 6º; manual,
  // R-4010/R-4020 dtFG), the date the título was settled.
  const ideEstab = (benef: string) =>
    `<ideEstab>${x([
      ["tpInscEstab", 1],
      ["nrInscEstab", empresa.cnpj],
    ])}<ideBenef>${benef}</ideBenef></ideEstab>`;
  const resumoPgto = (doc: string, lista: PagamentoReinf[]) => ({
    contraparte: doc,
    documentos: lista.length,
    bruto: soma(lista, (p) => p.bruto),
    irrf: soma(lista, (p) => p.irrf?.valor ?? 0),
    csrf: soma(lista, (p) => p.csrf?.valor ?? 0),
    inss: 0,
  });
  const porData = (a: PagamentoReinf, b: PagamentoReinf) =>
    a.data.localeCompare(b.data);
  const porPf = agrupar(pf, (p) => p.documento ?? "");
  for (const [doc, lista] of porPf) {
    const pgtos = lista
      .sort(porData)
      .map(
        (p) =>
          `<infoPgto>${x([
            ["dtFG", p.data],
            ["vlrRendBruto", vl(p.bruto)],
            ["vlrRendTrib", vl(p.irrf?.base ?? 0)],
            ["vlrIR", vl(p.irrf?.valor ?? 0)],
          ])}</infoPgto>`,
      )
      .join("");
    add(
      "R-4010",
      `${ideEvento(true, true)}${ideContri}${ideEstab(
        `${x([["cpfBenef", doc]])}<idePgto>${x([["natRend", NAT_REND_PF]])}${pgtos}</idePgto>`,
      )}`,
      resumoPgto(doc, lista),
    );
  }
  const porPj = agrupar(pj, (p) => p.documento ?? "");
  for (const [doc, lista] of porPj) {
    const pgtos = lista
      .sort(porData)
      .map(
        (p) =>
          `<infoPgto>${x([
            ["dtFG", p.data],
            ["vlrBruto", vl(p.bruto)],
          ])}<retencoes>${x([
            ["vlrBaseIR", p.irrf ? vl(p.irrf.base) : null],
            ["vlrIR", p.irrf ? vl(p.irrf.valor) : null],
            // CSRF withheld together (DARF 5952): the "agregado" fields.
            ["vlrBaseAgreg", p.csrf ? vl(p.csrf.base) : null],
            ["vlrAgreg", p.csrf ? vl(p.csrf.valor) : null],
          ])}</retencoes></infoPgto>`,
      )
      .join("");
    add(
      "R-4020",
      `${ideEvento(true, true)}${ideContri}${ideEstab(
        `${x([["cnpjBenef", doc]])}<idePgto>${x([["natRend", NAT_REND_PJ]])}${pgtos}</idePgto>`,
      )}`,
      resumoPgto(doc, lista),
    );
  }
  if (porPf.size || porPj.size)
    add(
      "R-4099",
      `${ideEvento(false, true)}${ideContri}${respInf}<infoFech>${x([
        ["fechRet", 0],
      ])}</infoFech>`,
      vazio,
    );

  // Only R-1000: nothing withheld in the month, nothing to send.
  return {
    eventos: eventos.length > 1 ? eventos : [],
    pendencias,
    avisos,
  };
}
