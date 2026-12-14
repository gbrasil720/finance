// EFD-Reinf events (leiaute 2.1.2, schemas v2_01_02) for one competência,
// from the withholdings recorded on contas a pagar e a receber. IN RFB
// 2.043/2021 and the Manual de Orientação do Usuário da EFD-Reinf.
// Out of scope: signature and transmission. Each event goes out unsigned, for
// the accountant to sign with the company's A1 certificate and transmit.

import {
  isValidCnpj,
  isValidCpf,
  normalizeCnpj,
  type RegimeTributario,
} from "./cnpj";
import {
  divergenciasNatureza,
  NAT_REND_PF,
  NAT_REND_PJ,
  naturezaDe,
} from "./natureza-rendimento";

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

// Natureza do rendimento: the título's own (naturezasRendimento), else the
// usual one for the kind of beneficiary.
export { NAT_REND_PF, NAT_REND_PJ };

/**
 * Tipo de serviço for the INSS withheld (Tabela 06: cessão de mão de obra e
 * empreitada). ponytail: fixed 100000001 (limpeza, conservação ou zeladoria);
 * the accountant changes it in the XML for any other service.
 */
export const TIPO_SERVICO = "100000001";

/** Defaults the accountant must confirm before signing. */
export const avisosReinf = [
  `Título sem natureza do rendimento vai com a padrão: ${NAT_REND_PJ} para PJ e ${NAT_REND_PF} para PF.`,
  `Tipo de serviço do INSS padrão: ${TIPO_SERVICO} (limpeza, conservação ou zeladoria).`,
  "R-4010/R-4020 usam a data do pagamento como fato gerador; se o crédito contábil veio antes, ajuste a data.",
  "R-1000 só precisa ir uma vez, na primeira entrega ou quando o cadastro mudar.",
  "Se o mês já foi transmitido, gerar de novo cria duplicidade: para retificar um evento, informe o nº do recibo dele.",
];

/**
 * tpAmb. The signed file carries it, so a file for production sent by
 * mistake becomes a real fiscal record: production restrita (2) is the
 * default until a test round has passed.
 */
export const ambientesReinf = { 1: "Produção", 2: "Produção restrita (teste)" };
export type AmbienteReinf = 1 | 2;

/** Receipt number of a transmitted event (nrRecibo). */
export const RECIBO_REINF =
  /^[0-9]{1,18}-[0-9]{2}-[0-9]{4}-[0-9]{4}-[0-9]{1,18}$/;
/** Events that can be rectified (indRetif 2 + nrRecibo). */
export const retificaveisReinf: EventoReinf[] = [
  "R-2010",
  "R-2020",
  "R-4010",
  "R-4020",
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
  id?: string; // título, so the screen can fix its natureza
  titulo: string; // description, for messages
  documento: string | null; // beneficiary's CPF/CNPJ
  data: string; // payment date, YYYY-MM-DD
  bruto: number; // centavos, before withholdings
  // aliquota: hundredths of a percent, to check against the natureza.
  irrf: { base: number; valor: number; aliquota?: number } | null;
  csrf: { base: number; valor: number } | null;
  // Natureza do rendimento (natRend); null = the default for PF/PJ.
  natRend?: string | null;
};

/** A service with INSS withheld (series R-2000). */
export type ServicoReinf = {
  lado: "tomado" | "prestado";
  titulo: string;
  documento: string | null; // the other party's CNPJ
  nota: string | null; // invoice number
  // Invoice date (the título's competência): must fall in perApur.
  emissao: string | null; // YYYY-MM-DD
  bruto: number;
  base: number;
  valor: number;
  aliquota: number; // hundredths of a percent; 350 = prestador on CPRB
};

export type EntradaReinf = {
  empresa: EmpresaReinf;
  mes: string;
  pagamentos: PagamentoReinf[];
  servicos: ServicoReinf[];
  agora: Date;
  ambiente?: AmbienteReinf;
  // Receipt of each event already transmitted, by file name: the event goes
  // out as a rectification (indRetif 2).
  recibos?: Record<string, string>;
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
const arquivoDe = (evento: EventoReinf, contraparte: string | null) =>
  `${evento}${contraparte ? `-${contraparte}` : ""}.xml`;
const soma = <T>(itens: T[], f: (i: T) => number) =>
  itens.reduce((s, i) => s + f(i), 0);

/**
 * The month's events, each as an unsigned XML. Only events with movement
 * are generated, plus R-1000 and the closing of each series that has any.
 * `pendencias` lists what blocks the file (fix the records, then generate
 * again); when there is any, no event is returned.
 */
export function gerarReinf({
  empresa,
  mes,
  pagamentos,
  servicos: todosServicos,
  agora,
  ambiente = 2,
  recibos = {},
}: EntradaReinf) {
  const pendencias: string[] = [];
  const avisos: string[] = [];
  // R-2010/R-2020 take a CNPJ only: INSS withheld from a CPF (autônomo) goes
  // to the eSocial (S-1200), not to the Reinf.
  const servicos = todosServicos.filter((s) => {
    if (normalizeCnpj(s.documento ?? "").length !== 11) return true;
    avisos.push(
      `INSS de "${s.titulo}" (pessoa física) vai pelo eSocial, não pela Reinf`,
    );
    return false;
  });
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
    const doc = normalizeCnpj(p.documento ?? "");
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
  // Each payment carries its natureza; with none, the default for its kind.
  // A PJ code in R-4010 (or PF in R-4020) is rejected by the Reinf: blocks.
  // Títulos whose natureza the screen offers to fix, with the reason.
  const corrigir: {
    id: string;
    titulo: string;
    natRend: string | null;
    pf: boolean;
    motivo: string;
  }[] = [];
  const marcar = (p: PagamentoReinf, pf: boolean, motivo: string) => {
    if (p.id)
      corrigir.push({
        id: p.id,
        titulo: p.titulo,
        natRend: p.natRend ?? null,
        pf,
        motivo,
      });
  };
  const semNatureza: string[] = [];
  for (const [lista, ehPf] of [
    [pf, true],
    [pj, false],
  ] as const)
    for (const p of lista) {
      if (!p.natRend) {
        semNatureza.push(`"${p.titulo}"`);
        marcar(p, ehPf, "Sem natureza: foi a padrão");
        p.natRend = ehPf ? NAT_REND_PF : NAT_REND_PJ;
        continue;
      }
      const n = naturezaDe(p.natRend);
      if (n && n.beneficiario !== (ehPf ? "pf" : "pj")) {
        const motivo = `Natureza ${n.codigo} de "${p.titulo}" é para pessoa ${n.beneficiario === "pf" ? "física" : "jurídica"}: troque a natureza ou o favorecido`;
        pendencias.push(motivo);
        marcar(p, ehPf, motivo);
        continue;
      }
      // CSRF goes as "agregado" (vlrAgreg): a natureza with no CSRF code in
      // the Anexo I (15001 cooperativas) has none, and the Reinf rejects it.
      if (n && !ehPf && p.csrf && !n.csrf) {
        const motivo = `Natureza ${n.codigo} de "${p.titulo}" não tem CSRF no Anexo I: troque a natureza ou tire a CSRF`;
        pendencias.push(motivo);
        marcar(p, ehPf, motivo);
        continue;
      }
      const divergencias = divergenciasNatureza(p.natRend, {
        pf: ehPf,
        irrf: ehPf ? null : (p.irrf?.aliquota ?? null),
        csrf: false,
      });
      for (const a of divergencias) avisos.push(`"${p.titulo}": ${a}`);
      if (divergencias.length) marcar(p, ehPf, divergencias.join("; "));
    }
  if (semNatureza.length)
    avisos.push(
      `Sem natureza do rendimento, foi a padrão (${NAT_REND_PJ} para PJ, ${NAT_REND_PF} para PF): ${semNatureza.join(", ")}`,
    );
  for (const s of servicos) {
    const doc = normalizeCnpj(s.documento ?? "");
    if (doc.length !== 14 || !isValidCnpj(doc))
      pendencias.push(
        `Informe o CNPJ do ${s.lado === "tomado" ? "prestador" : "tomador"} de "${s.titulo}"`,
      );
    const nota = digitos(s.nota);
    if (!nota || nota.length > 15)
      pendencias.push(`Informe o número da nota no documento de "${s.titulo}"`);
    // dtEmissaoNF must fall in perApur: the due date is no stand-in.
    if (!s.emissao)
      pendencias.push(`Informe a competência (mês da nota) de "${s.titulo}"`);
  }
  for (const [arquivo, recibo] of Object.entries(recibos))
    if (!RECIBO_REINF.test(recibo))
      pendencias.push(`Recibo inválido para ${arquivo}: ${recibo}`);
  if (pendencias.length) return { eventos: [], pendencias, avisos, corrigir };

  // Root of 8 positions, alphanumeric since NT 03/2026 (leiaute 2.1.2).
  const raiz = empresa.cnpj.slice(0, 8);
  const stamp = agora.toISOString().replace(/\D/g, "").slice(0, 14);
  let seq = 0;
  const eventos: (ResumoEvento & { xml: string })[] = [];

  /** For a rectifiable event pass its file name: a receipt makes it 2. */
  const ideEvento = (arquivo: string | null, periodo: boolean) =>
    `<ideEvento>${x([
      ["indRetif", arquivo ? (recibos[arquivo] ? 2 : 1) : null],
      ["nrRecibo", arquivo ? recibos[arquivo] : null],
      ["perApur", periodo ? mes : null],
      ["tpAmb", ambiente],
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
    // ID + tpInsc + nrInsc in 14 positions (the root, zero-filled) +
    // AAAAMMDDHHMMSS + sequence (5). Manual do Desenvolvedor 2.8 item 2.5:
    // the root may hold letters, e.g. ID1A2CD567H000000...
    const id = `ID1${raiz}000000${stamp}${String(++seq).padStart(5, "0")}`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?><Reinf xmlns="http://www.reinf.esocial.gov.br/schemas/${schema}/v2_01_02"><${tag} id="${id}">${corpo}</${tag}></Reinf>`;
    const arquivo = arquivoDe(evento, resumo.contraparte);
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
    `${ideEvento(null, false)}${ideContri}<infoContri><inclusao><idePeriodo><iniValid>${mes}</iniValid></idePeriodo><infoCadastro>${x(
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
            ["dtEmissaoNF", s.emissao ?? ""],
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
      (s) => normalizeCnpj(s.documento ?? ""),
    );
  const tomados = porParte("tomado");
  for (const [doc, lista] of tomados)
    add(
      "R-2010",
      `${ideEvento(arquivoDe("R-2010", doc), true)}${ideContri}<infoServTom><ideEstabObra>${x(
        [
          ["tpInscEstab", 1],
          ["nrInscEstab", empresa.cnpj],
          ["indObra", 0],
        ],
      )}<idePrestServ>${x([["cnpjPrestador", doc]])}${totais(lista)}${x([
        // 1 = prestador on CPRB: INSS withheld at 3,5% (Lei 12.546/2011,
        // art. 7º, §6º) instead of 11%.
        ["indCPRB", lista.some((s) => s.aliquota === 350) ? 1 : 0],
      ])}${nfs(lista)}</idePrestServ></ideEstabObra></infoServTom>`,
      resumoServ(doc, lista),
    );
  const prestados = porParte("prestado");
  for (const [doc, lista] of prestados)
    add(
      "R-2020",
      `${ideEvento(arquivoDe("R-2020", doc), true)}${ideContri}<infoServPrest><ideEstabPrest>${x(
        [
          ["tpInscEstabPrest", 1],
          ["nrInscEstabPrest", empresa.cnpj],
        ],
      )}<ideTomador>${x([
        ["tpInscTomador", 1],
        ["nrInscTomador", doc],
        ["indObra", 0],
      ])}${totais(lista)}${nfs(lista)}</ideTomador></ideEstabPrest></infoServPrest>`,
      resumoServ(doc, lista),
    );
  if (tomados.size || prestados.size)
    add(
      "R-2099",
      `${ideEvento(null, true)}${ideContri}${respInf}<infoFech>${x([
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

  // R-4010/R-4020: one event per beneficiary, one <infoPgto> per day.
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
  // One <infoPgto> per dtFG: payments on the same day add up.
  const soma2 = (
    a: { base: number; valor: number } | null,
    b: { base: number; valor: number } | null,
  ) =>
    a && b ? { base: a.base + b.base, valor: a.valor + b.valor } : (a ?? b);
  const porDia = (lista: PagamentoReinf[]) =>
    [...agrupar(lista, (p) => p.data)]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([data, dia]) => ({
        data,
        bruto: soma(dia, (p) => p.bruto),
        irrf: dia.map((p) => p.irrf).reduce(soma2),
        csrf: dia.map((p) => p.csrf).reduce(soma2),
      }));
  // One <idePgto> per natureza (up to 100 per beneficiary), each with its
  // own <infoPgto> per day: leiaute R-4010/R-4020, idePgto/natRend.
  const idePgtos = (
    lista: PagamentoReinf[],
    pgtos: (dia: PagamentoReinf[]) => string,
  ) =>
    [...agrupar(lista, (p) => p.natRend ?? "")]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([natRend, grupo]) =>
          `<idePgto>${x([["natRend", natRend]])}${pgtos(grupo)}</idePgto>`,
      )
      .join("");
  const porPf = agrupar(pf, (p) => p.documento ?? "");
  for (const [doc, lista] of porPf) {
    const pgtos = (dia: PagamentoReinf[]) =>
      porDia(dia)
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
      `${ideEvento(arquivoDe("R-4010", doc), true)}${ideContri}${ideEstab(
        `${x([["cpfBenef", doc]])}${idePgtos(lista, pgtos)}`,
      )}`,
      resumoPgto(doc, lista),
    );
  }
  const porPj = agrupar(pj, (p) => p.documento ?? "");
  for (const [doc, lista] of porPj) {
    const pgtos = (dia: PagamentoReinf[]) =>
      porDia(dia)
        .map(
          (p) =>
            `<infoPgto>${x([
              ["dtFG", p.data],
              ["vlrBruto", vl(p.bruto)],
            ])}<retencoes>${x([
              ["vlrBaseIR", p.irrf ? vl(p.irrf.base) : null],
              ["vlrIR", p.irrf ? vl(p.irrf.valor) : null],
              // CSRF withheld together (DARF 5952): the "agregado" fields.
              // Waived (up to R$ 10, Lei 10.833/2003, art. 31, §3º): the base
              // goes alone, with no amount withheld.
              ["vlrBaseAgreg", p.csrf ? vl(p.csrf.base) : null],
              ["vlrAgreg", p.csrf?.valor ? vl(p.csrf.valor) : null],
            ])}</retencoes></infoPgto>`,
        )
        .join("");
    add(
      "R-4020",
      `${ideEvento(arquivoDe("R-4020", doc), true)}${ideContri}${ideEstab(
        `${x([["cnpjBenef", doc]])}${idePgtos(lista, pgtos)}`,
      )}`,
      resumoPgto(doc, lista),
    );
  }
  if (porPf.size || porPj.size)
    add(
      "R-4099",
      `${ideEvento(null, true)}${ideContri}${respInf}<infoFech>${x([
        ["fechRet", 0],
      ])}</infoFech>`,
      vazio,
    );

  // Only R-1000: nothing withheld in the month, nothing to send.
  return {
    eventos: eventos.length > 1 ? eventos : [],
    pendencias,
    avisos,
    corrigir,
  };
}
