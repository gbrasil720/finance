// SPED text files from the month's imported NF-e, CT-e and NFS-e: EFD ICMS/IPI (Ato COTEPE/ICMS
// 44/2018 and Guia Prático) and EFD-Contribuições (IN RFB 1.252/2012 and its
// Guia Prático). Pipe-separated lines, Latin-1, CRLF.
// Out of scope: transmission and digital signature (the PVA does both).

import {
  isValidDocumento,
  isValidMunicipioIbge,
  nomesCampoFiscal,
  type RegimeTributario,
} from "./cnpj";
import {
  type ClasseItem,
  classeCfop,
  type LinhaApuracao,
  type TotaisMes,
} from "./fiscal";

export type EmpresaSped = {
  nome: string;
  cnpj: string;
  regime: RegimeTributario;
  uf: string | null;
  inscricaoEstadual: string | null;
  codigoMunicipio: string | null;
  cep: string | null;
  endereco: string | null;
  numero: string | null;
  bairro: string | null;
  contadorNome: string | null;
  contadorCpf: string | null;
  contadorCrc: string | null;
  contadorEmail: string | null;
  contadorCodigoMunicipio: string | null; // 0100 COD_MUN, required by the PVA
  // COD_CTA of the EFD-Contribuições (accounting codes, 0500): revenue and
  // purchases. Required in the Real; optional in the Presumido.
  contaContabilReceita: string | null;
  contaContabilCompras: string | null;
};

export type ItemSped = {
  n: number;
  descricao: string;
  ncm: string;
  cfop: string;
  cst: string;
  origem: string;
  codigo: string;
  unidade: string;
  quantidade: string;
  valor: number;
  baseIcms: number;
  aliqIcms: number;
  icms: number;
  baseIcmsSt: number;
  icmsSt: number;
  ipi: number;
  // The accountant's overrides (fiscal.reclassificar); null = CFOP / XML.
  classe?: ClasseItem | null;
  incluiTotal?: boolean;
  incluiTotalAjuste?: boolean | null;
};

/** Same class and products-total rule as the apuração (totaisPorMes). */
const classeDe = (d: DocSped, i: ItemSped) =>
  i.classe ?? classeCfop(i.cfop, d.lado);
const noTotal = (i: ItemSped) => i.incluiTotalAjuste ?? i.incluiTotal ?? true;

export type DocSped = {
  chave: string;
  modelo: string;
  serie: string;
  numero: string;
  emissao: string; // YYYY-MM-DD
  lado: "entrada" | "saida";
  emitenteDocumento: string;
  emitenteNome: string;
  destinatarioDocumento: string;
  destinatarioNome: string;
  total: number;
  produtos: number;
  pis: number;
  cofins: number;
  cancelada: boolean;
  participante: {
    ie: string;
    codigoMunicipio: string;
    codigoPais: string;
    endereco: string;
    numero: string;
    bairro: string;
  } | null;
  itens: ItemSped[];
  // CT-e (modelo "57"): route and contract; null if imported before it was read.
  transporte?: {
    origem: string;
    destino: string;
    tipo: "0" | "1";
    frete: "0" | "1" | "2";
  } | null;
  // NFS-e (modelo "nfse"): the service, with no items.
  servico?: {
    codigo: string; // cTribNac
    descricao: string;
    valor: number;
    desconto: number; // unconditional, out of revenue
    iss: number;
    pisRetido: number;
    cofinsRetido: number;
    emitida?: string | null; // issue date; emissao holds the competência
  } | null;
};

const ehCte = (d: DocSped) => d.modelo === "57";
/** SER of a CT-e: 3 positions, "000" without series, as in its key. */
const serieCte = (d: DocSped) => d.serie.padStart(3, "0");
/** VL_NT: what of the service is not ICMS base. */
const naoTributado = (d: DocSped, base: number) => Math.max(0, d.total - base);
/** Freight the company pays as remetente (CIF): on its own sale. */
const freteNaVenda = (d: DocSped) => d.transporte?.frete === "0";

/**
 * CT-e imported before their route was read (0036): D100 needs it
 * (COD_MUN_ORIG/DEST, IND_FRT). Importing the XML again fills it in.
 */
export const ctesSemTrajeto = (docs: DocSped[]) =>
  docs.filter((d) => ehCte(d) && !d.cancelada && !d.transporte);
const ehNfse = (d: DocSped) => d.modelo === "nfse";

export const arquivosSped = ["icms-ipi", "contribuicoes"] as const;
export type ArquivoSped = (typeof arquivosSped)[number];

const obrigatorios: Record<ArquivoSped, (keyof EmpresaSped)[]> = {
  "icms-ipi": [
    "uf",
    "inscricaoEstadual",
    "codigoMunicipio",
    "cep",
    "endereco",
    "bairro",
    "contadorNome",
    "contadorCpf",
    "contadorCrc",
    "contadorEmail",
    "contadorCodigoMunicipio",
  ],
  contribuicoes: [
    "uf",
    "codigoMunicipio",
    "contadorNome",
    "contadorCpf",
    "contadorCrc",
    "contadorEmail",
    "contadorCodigoMunicipio",
  ],
};

/** Company fields the file needs and that are still empty. */
export function camposFaltando(empresa: EmpresaSped, arquivo: ArquivoSped) {
  const faltam = obrigatorios[arquivo].filter((k) => !empresa[k]);
  // The EFD ICMS/IPI is for ICMS taxpayers: a registered IE, not "ISENTO".
  if (arquivo === "icms-ipi" && empresa.inscricaoEstadual === "ISENTO") {
    faltam.push("inscricaoEstadual");
  }
  // The Real keeps books (ECD): the PVA wants COD_CTA on every document.
  if (arquivo === "contribuicoes" && empresa.regime === "real") {
    for (const k of ["contaContabilReceita", "contaContabilCompras"] as const)
      if (!empresa[k]) faltam.push(k);
  }
  return faltam as Exclude<keyof EmpresaSped, "nome" | "cnpj" | "regime">[];
}

export type PendenciaSped = {
  tipo: "bloqueio" | "aviso"; // bloqueio: the PVA would reject the file
  mensagem: string; // what is wrong and how to fix it
  acao: "empresa" | "notas" | "contador"; // where it is fixed
};

const reais = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const nomeDoc = (d: DocSped) =>
  `${d.modelo === "57" ? "CT-e" : d.modelo === "nfse" ? "NFS-e" : "NF-e"} ${d.numero}`;

/**
 * What the PVA would reject (bloqueio) or the accountant must confirm (aviso)
 * before the file is downloaded, each with how to fix it. `icms` is the
 * month's ICMS apuração line, compared with the documents (EFD ICMS/IPI).
 */
export function pendenciasSped(
  e: EmpresaSped,
  arquivo: ArquivoSped,
  docs: DocSped[],
  icms?: LinhaApuracao,
): PendenciaSped[] {
  const out: PendenciaSped[] = [];
  const bloqueio = (mensagem: string, acao: PendenciaSped["acao"]) =>
    out.push({ tipo: "bloqueio", mensagem, acao });
  const aviso = (mensagem: string, acao: PendenciaSped["acao"]) =>
    out.push({ tipo: "aviso", mensagem, acao });

  const faltam = camposFaltando(e, arquivo);
  if (faltam.length)
    bloqueio(
      `Complete o cadastro da empresa: ${faltam.map((k) => nomesCampoFiscal[k]).join(", ")}. Preencha em Configurações > Empresa, seções "Dados fiscais (SPED)" e "Contador"`,
      "empresa",
    );
  const icmsIpi = arquivo === "icms-ipi";
  // NFS-e are ISS: they stay out of the EFD ICMS/IPI.
  const doArquivo = docs.filter((d) => !icmsIpi || d.modelo !== "nfse");
  const semTrajeto = ctesSemTrajeto(doArquivo);
  if (semTrajeto.length)
    bloqueio(
      `Importe de novo o XML destes CT-e para ler o trajeto e o frete: ${semTrajeto.map((d) => d.numero).join(", ")}`,
      "notas",
    );
  // 0150 COD_MUN is required for a Brazilian party (Guia Prático, 0150);
  // checked on the document the 0150 takes for each party.
  const semMunicipio = [...partesSped(doArquivo, e.cnpj).values()].filter(
    (d) => brasileira(d) && !municipioValido(d),
  );
  if (semMunicipio.length)
    bloqueio(
      `Participante sem município válido (código IBGE) em ${semMunicipio.map(nomeDoc).join(", ")}: importe de novo o XML; se o XML não traz o município, peça ao emitente uma nota corrigida`,
      "notas",
    );
  // 0150 CNPJ/CPF: the PVA checks the check digits (MSG_VALIDA_CNPJ).
  const docInvalido = doArquivo.filter((d) => {
    const doc = temParte(d) ? parteDe(d, e.cnpj).doc : "";
    return doc !== "" && !isValidDocumento(doc);
  });
  if (docInvalido.length)
    bloqueio(
      `Participante com CNPJ/CPF inválido em ${docInvalido.map(nomeDoc).join(", ")}: confira o XML importado; se o documento está errado na nota, peça ao emitente uma nota corrigida`,
      "notas",
    );
  // C100/D100 CHV_NFE/CHV_CTE: the PVA checks the key's DV (MSG_VALIDA_CHV_NFE).
  const chaveInvalida = doArquivo.filter(
    (d) =>
      ["55", "57", "65"].includes(d.modelo) &&
      !(
        /^[0-9A-Z]{44}$/.test(d.chave) &&
        dvMod11(d.chave.slice(0, 43)) === d.chave[43]
      ),
  );
  if (chaveInvalida.length)
    bloqueio(
      `Chave de acesso inválida em ${chaveInvalida.map(nomeDoc).join(", ")}: importe de novo o XML autorizado da nota`,
      "notas",
    );
  // 0200 COD_NCM: the PVA accepts it empty, but the SEFAZ cross-checks it
  // with the NF-e, so an item without one is worth a look.
  // The items that become C170 (own NF-e stay out of the EFD ICMS/IPI).
  const itensC170 = (teste: (i: DocSped["itens"][number]) => boolean) =>
    doArquivo.flatMap((d) =>
      d.cancelada || d.modelo === "57" || (icmsIpi && proprio(d, e.cnpj))
        ? []
        : d.itens.filter(teste).map((i) => `${nomeDoc(d)} item ${i.n}`),
    );
  // C170 QTD must be above zero (MSG_MAIOR_ZERO).
  const semQtd = itensC170((i) => !(Number(i.quantidade) > 0));
  if (semQtd.length)
    bloqueio(
      `Item sem quantidade em ${semQtd.join(", ")}: importe de novo o XML autorizado da nota`,
      "notas",
    );
  const semNcm = itensC170((i) => !/^\d{8}$/.test(i.ncm));
  if (semNcm.length)
    aviso(
      `Item sem NCM válido (8 dígitos): ${semNcm.join(", ")}. Confira com o emitente; se a nota foi corrigida, importe-a de novo`,
      "notas",
    );
  // E110 must close with C190 + D190: the apuração and the documents.
  if (icmsIpi && icms) {
    let debito = 0;
    let credito = 0;
    for (const d of doArquivo) {
      if (d.cancelada) continue;
      const v = somaDe(analitico(e, d))("icms");
      if (d.lado === "saida") debito += v;
      else credito += v;
    }
    if (debito !== icms.debito || credito !== icms.credito)
      bloqueio(
        `A apuração do ICMS (débitos ${reais(icms.debito)}, créditos ${reais(icms.credito)}) não fecha com as notas (débitos ${reais(debito)}, créditos ${reais(credito)}): reimporte as notas do mês ou revise as reclassificações`,
        "notas",
      );
    // Only SP's code was validated in the PVA (cenários); the other UFs come
    // from the PVA's tables but the accountant confirms them.
    const codRec = codigoReceitaIcms[e.uf ?? ""];
    if (icms.aRecolher > 0 && !codRec)
      aviso(
        `Sem código de receita do ICMS para ${e.uf ?? "a UF"}: informe o COD_REC do registro E116 no PVA antes de transmitir`,
        "contador",
      );
    else if (icms.aRecolher > 0 && e.uf !== "SP")
      aviso(
        `Código de receita do ICMS (COD_REC ${codRec}, registro E116) tirado da tabela de ${e.uf}: confira o COD_REC no PVA antes de transmitir`,
        "contador",
      );
  }
  if (
    !icmsIpi &&
    e.contaContabilReceita &&
    e.contaContabilReceita === e.contaContabilCompras
  )
    aviso(
      "A mesma conta contábil está em receitas e em compras: o arquivo leva um só registro 0500, de receita. Confirme as contas com o contador",
      "contador",
    );
  if (!doArquivo.length)
    aviso(
      arquivo === "contribuicoes"
        ? "Nenhuma nota no mês: o arquivo vai sem movimento (registro 0120, motivo 04). Confirme que não houve receita nem crédito"
        : "Nenhuma nota no mês: o arquivo vai sem movimento. Confirme que não houve operações",
      "contador",
    );
  return out;
}

// --- formatting -------------------------------------------------------------

/** Text field: Latin-1 only, no separators or line breaks. */
const txt = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFC")
    .replace(/[|\p{Cc}]/gu, " ")
    .replace(/[^ -ÿ]/g, "?")
    .trim();
/** Centavos as "1234,56". */
const vl = (c: number) => {
  const s = Math.abs(c).toString().padStart(3, "0");
  return `${c < 0 ? "-" : ""}${s.slice(0, -2)},${s.slice(-2)}`;
};
/** Hundredths of a percent (1800) as "18,00". */
const aliq = (h: number) => vl(h);
/** A rate (0.0165) as a percent with 4 decimals: "1,6500". */
const aliq4 = (r: number) => (r * 100).toFixed(4).replace(".", ",");
const qtd = (q: string) =>
  q
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "")
    .replace(".", ",");
const data = (iso: string) => {
  const [a, m, d] = iso.split("-");
  return `${d}${m}${a}`;
};
const periodo = (mes: string) => {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  const fim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  return {
    ini: data(`${mes}-01`),
    fim: data(fim),
    mmaaaa: `${mes.slice(5)}${mes.slice(0, 4)}`,
  };
};

/** Collects records in order and closes each block and the file (bloco 9). */
class Arquivo {
  linhas: string[] = [];
  private bloco = 0;
  add(...campos: (string | number)[]) {
    // Every field, not only names: values read from an uploaded XML must not
    // add separators or lines to the file.
    this.linhas.push(`|${campos.map((c) => txt(String(c))).join("|")}|`);
    this.bloco++;
  }
  /** Opens a block; empty blocks get IND_MOV = 1 and only their closing. */
  abre(letra: string, comDados: boolean) {
    this.bloco = letra === "0" ? 1 : 0; // QTD_LIN_0 counts the 0000 too
    this.add(`${letra}001`, comDados ? 0 : 1);
  }
  fecha(letra: string) {
    this.add(`${letra}990`, this.bloco + 1);
  }
  vazio(letra: string) {
    this.abre(letra, false);
    this.fecha(letra);
  }
  /** Bloco 9: one 9900 per record type (itself included) and the totals. */
  texto() {
    const conta = new Map<string, number>();
    for (const l of this.linhas) {
      const reg = l.slice(1, 5);
      conta.set(reg, (conta.get(reg) ?? 0) + 1);
    }
    conta.set("9001", 1);
    conta.set("9990", 1);
    conta.set("9999", 1);
    conta.set("9900", conta.size + 1);
    this.abre("9", true);
    for (const [reg, n] of conta) this.add("9900", reg, n);
    this.add("9990", this.bloco + 2); // + 9990 and 9999
    this.add("9999", this.linhas.length + 1);
    return `${this.linhas.join("\r\n")}\r\n`;
  }
}

/** File bytes: ISO 8859-1, as the PVA reads them. */
export function latin1(texto: string) {
  return Uint8Array.from(texto, (c) => c.charCodeAt(0) & 0xff);
}

// --- shared records ---------------------------------------------------------

const PIS_COFINS = {
  presumido: { pis: 0.0065, cofins: 0.03 },
  real: { pis: 0.0165, cofins: 0.076 },
} as const;

const proprio = (d: DocSped, cnpj: string) => d.emitenteDocumento === cnpj;
const parteDe = (d: DocSped, cnpj: string) =>
  proprio(d, cnpj)
    ? { doc: d.destinatarioDocumento, nome: d.destinatarioNome }
    : { doc: d.emitenteDocumento, nome: d.emitenteNome };
/** NFC-e (65) has no participant; cancelled notes keep only their key. */
const temParte = (d: DocSped) => d.modelo !== "65" && !d.cancelada;
/** NFS-e leave the country empty: no country is Brazil, as in the 0150. */
const brasileira = (d: DocSped) =>
  (d.participante?.codigoPais || "01058") === "01058";
const municipioValido = (d: DocSped) =>
  isValidMunicipioIbge(d.participante?.codigoMunicipio ?? "");
/**
 * The document each party's 0150 is written from: one per CNPJ/CPF,
 * preferring one whose município is valid.
 */
function partesSped(docs: DocSped[], cnpj: string) {
  const partes = new Map<string, DocSped>();
  for (const d of docs.filter(temParte)) {
    const { doc } = parteDe(d, cnpj);
    const atual = partes.get(doc);
    if (doc && (!atual || (!municipioValido(atual) && municipioValido(d))))
      partes.set(doc, d);
  }
  return partes;
}

/**
 * Module 11 check digit, weights 2..9 from the right, of the NF-e/CT-e key
 * (MOC 7.0, 2.2.6.2); charCodeAt - 48 also covers the alphanumeric CNPJ.
 */
export function dvMod11(base: string) {
  let soma = 0;
  let peso = 2;
  for (let i = base.length - 1; i >= 0; i--) {
    soma += (base.charCodeAt(i) - 48) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const r = soma % 11;
  return String(r < 2 ? 0 : 11 - r);
}

/**
 * The XML of a purchase carries the supplier's CFOP (5102); the books use the
 * entry one (1102). ponytail: first digit only (5405 stays 1405, not 1403);
 * an accountant may want a CFOP map per company.
 */
const cfopEscrito = (d: DocSped, cfop: string, cnpj: string) =>
  d.lado === "entrada" && !proprio(d, cnpj)
    ? ({ "5": "1", "6": "2", "7": "3" }[cfop[0] ?? ""] ?? cfop[0]) +
      cfop.slice(1)
    : cfop;

/**
 * CST_ICMS: origin + Tabela B. ponytail: CSOSN of a Simples supplier becomes
 * 90 (outras); the accountant may prefer another mapping.
 */
const cstIcms = (i: ItemSped) =>
  `${i.origem || "0"}${/^\d{2}$/.test(i.cst) ? i.cst : "90"}`;

/** pICMS; notes imported before it was read get it from base and value. */
const aliqDe = (i: ItemSped) =>
  i.aliqIcms || (i.baseIcms ? Math.round((i.icms * 10000) / i.baseIcms) : 0);

/** ICMS of an entry counts only when it gives credit (Guia Prático, C170). */
const icmsDoItem = (d: DocSped, i: ItemSped) =>
  d.lado === "saida" || classeDe(d, i) !== "outro"
    ? { base: i.baseIcms, aliq: aliqDe(i), icms: i.icms }
    : { base: 0, aliq: 0, icms: 0 };

/** Own code for a supplier's item. ponytail: CNPJ root + cProd, no catalog. */
const codItem = (d: DocSped, i: ItemSped, cnpj: string) =>
  (proprio(d, cnpj)
    ? i.codigo || `ITEM${i.n}`
    : `${d.emitenteDocumento.slice(0, 8)}-${i.codigo || i.n}`
  ).slice(0, 60);

function registro0100(f: Arquivo, e: EmpresaSped) {
  f.add(
    "0100",
    txt(e.contadorNome),
    e.contadorCpf ?? "",
    txt(e.contadorCrc),
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    txt(e.contadorEmail),
    e.contadorCodigoMunicipio ?? "",
  );
}

function registros0150a0200(
  f: Arquivo,
  e: EmpresaSped,
  docs: DocSped[],
  comItens: DocSped[],
  contribuicoes: boolean,
  servicos: DocSped[] = [],
  codServ: (d: DocSped) => string = () => "",
) {
  for (const [doc, d] of partesSped(docs, e.cnpj)) {
    const p = d.participante;
    const ie = p?.ie && p.ie !== "ISENTO" ? p.ie : "";
    f.add(
      "0150",
      doc,
      txt(parteDe(d, e.cnpj).nome).slice(0, 100),
      p?.codigoPais || "01058",
      doc.length === 14 ? doc : "",
      doc.length === 11 ? doc : "",
      txt(ie),
      p?.codigoMunicipio ?? "",
      "",
      txt(p?.endereco),
      txt(p?.numero),
      "",
      txt(p?.bairro),
    );
  }
  const unidades = new Set<string>();
  const itens = new Map<string, ItemSped>();
  for (const d of comItens) {
    for (const i of d.itens) {
      unidades.add(txt(i.unidade) || "UN");
      const cod = codItem(d, i, e.cnpj);
      if (!itens.has(cod)) itens.set(cod, i);
    }
  }
  if (servicos.length) unidades.add("UN");
  // DESCR must differ from UNID (Guia Prático, 0190).
  for (const u of unidades) f.add("0190", u, `Unidade ${u}`);
  for (const [cod, i] of itens) {
    // TIPO_ITEM 00: goods for resale. ponytail: raw materials (01) need a
    // per-item setting.
    const campos = [
      txt(cod),
      txt(i.descricao),
      "",
      "",
      txt(i.unidade) || "UN",
      "00",
      i.ncm,
      "",
      i.ncm.slice(0, 2),
      "",
      "",
    ];
    if (!contribuicoes) campos.push(""); // CEST, EFD ICMS/IPI only
    f.add("0200", ...campos);
  }
  // TIPO_ITEM 09 (serviços) with COD_LST, the LC 116 item ("17.01").
  const vistos = new Set<string>();
  for (const d of servicos) {
    const cod = codServ(d);
    if (vistos.has(cod)) continue;
    vistos.add(cod);
    const c = d.servico?.codigo ?? "";
    f.add(
      "0200",
      txt(cod),
      txt(d.servico?.descricao) || "Servico",
      "",
      "",
      "UN",
      "09",
      "",
      "",
      "",
      /^\d{4}/.test(c) ? `${c.slice(0, 2)}.${c.slice(2, 4)}` : "",
      "",
    );
  }
}

/**
 * Own code for a service, like codItem: cTribNac, CNPJ root for a supplier.
 * Products and services share 0200, so a code some cProd already took gets
 * "-S" until it is free.
 */
function codServico(d: DocSped, cnpj: string, produtos: Set<string>) {
  let cod = `${proprio(d, cnpj) ? "" : `${d.emitenteDocumento.slice(0, 8)}-`}S${d.servico?.codigo || "0"}`;
  while (produtos.has(cod)) cod += "-S";
  return cod;
}

type Grupo = {
  cst: string;
  cfop: string;
  aliq: number;
  opr: number;
  base: number;
  icms: number;
  baseSt: number;
  st: number;
  ipi: number;
};

/** C190/D190: the document's items by CST, CFOP and rate. */
function analitico(e: EmpresaSped, d: DocSped) {
  const grupos = new Map<string, Grupo>();
  for (const i of d.itens) {
    const ic = icmsDoItem(d, i);
    const g: Grupo = {
      cst: cstIcms(i),
      cfop: cfopEscrito(d, i.cfop, e.cnpj),
      aliq: ic.aliq,
      opr: 0,
      base: 0,
      icms: 0,
      baseSt: 0,
      st: 0,
      ipi: 0,
    };
    const k = `${g.cst}|${g.cfop}|${g.aliq}`;
    const atual = grupos.get(k) ?? g;
    // ponytail: freight, insurance and discounts are not stored per item, so
    // VL_OPR may differ from VL_DOC on notes that carry them.
    atual.opr += i.valor + i.icmsSt + i.ipi;
    atual.base += ic.base;
    atual.icms += ic.icms;
    atual.baseSt += i.baseIcmsSt;
    atual.st += i.icmsSt;
    atual.ipi += i.ipi;
    grupos.set(k, atual);
  }
  return grupos;
}
const somaDe = (grupos: Map<string, Grupo>) => (k: keyof Grupo) =>
  [...grupos.values()].reduce((s, g) => s + (g[k] as number), 0);

/** C100 with its C170 (when given) and C190, consistent with each other. */
function registrosC100(
  f: Arquivo,
  e: EmpresaSped,
  d: DocSped,
  c170: ((i: ItemSped, n: number) => (string | number)[]) | null,
  c190: boolean,
  // EFD-Contribuições: VL_PIS/VL_COFINS are the sums of its C170.
  pisCofins: { pis: number; cofins: number } = d,
) {
  const operacao = d.lado === "saida" ? 1 : 0;
  const emitente = proprio(d, e.cnpj) ? 0 : 1;
  if (d.cancelada) {
    f.add(
      "C100",
      operacao,
      emitente,
      "",
      d.modelo,
      "02",
      d.serie,
      d.numero,
      d.chave,
      ...Array(20).fill(""),
    );
    return;
  }
  const grupos = analitico(e, d);
  const soma = somaDe(grupos);
  f.add(
    "C100",
    operacao,
    emitente,
    temParte(d) ? parteDe(d, e.cnpj).doc : "",
    d.modelo,
    "00",
    d.serie,
    d.numero,
    d.chave,
    data(d.emissao),
    data(d.emissao), // ponytail: entry date unknown, emission date used
    vl(d.total),
    "2", // IND_PGTO: outros (payment terms are not read)
    vl(0),
    vl(0),
    vl(d.produtos),
    "9", // IND_FRT: sem frete
    vl(0),
    vl(0),
    vl(0),
    vl(soma("base")),
    vl(soma("icms")),
    vl(soma("baseSt")),
    vl(soma("st")),
    vl(soma("ipi")),
    vl(pisCofins.pis),
    vl(pisCofins.cofins),
    vl(0),
    vl(0),
  );
  if (c170) {
    for (const [n, i] of d.itens.entries()) f.add("C170", ...c170(i, n + 1));
  }
  if (c190) {
    for (const g of grupos.values()) {
      f.add(
        "C190",
        g.cst,
        g.cfop,
        aliq(g.aliq),
        vl(g.opr),
        vl(g.base),
        vl(g.icms),
        vl(g.baseSt),
        vl(g.st),
        vl(0),
        vl(g.ipi),
        "",
      );
    }
  }
}

/** C170 fields up to VL_ICMS_ST plus the empty IPI group (not an IPI taxpayer). */
function c170Base(e: EmpresaSped, d: DocSped, i: ItemSped, n: number) {
  const ic = icmsDoItem(d, i);
  return [
    n,
    txt(codItem(d, i, e.cnpj)),
    "",
    qtd(i.quantidade),
    txt(i.unidade) || "UN",
    vl(i.valor),
    vl(0),
    "0",
    cstIcms(i),
    cfopEscrito(d, i.cfop, e.cnpj),
    "",
    vl(ic.base),
    aliq(ic.aliq),
    vl(ic.icms),
    vl(i.baseIcmsSt),
    "",
    vl(i.icmsSt),
    "",
    "",
    "",
    "",
    "",
    "",
  ];
}

// --- EFD ICMS/IPI -----------------------------------------------------------

/**
 * D100 + D190 of a CT-e (Guia Prático EFD ICMS/IPI, bloco D): own CT-e as
 * saída, the ones the company takes as entrada, ICMS by the same rules as
 * C190, so C190 + D190 close with E110.
 */
function registrosD100Icms(f: Arquivo, e: EmpresaSped, d: DocSped) {
  const operacao = d.lado === "saida" ? 1 : 0;
  const emitente = proprio(d, e.cnpj) ? 0 : 1;
  const t = d.transporte;
  if (d.cancelada) {
    f.add(
      "D100",
      operacao,
      emitente,
      "",
      "57",
      "02",
      serieCte(d),
      "",
      d.numero,
      d.chave,
      ...Array(15).fill(""),
    );
    return;
  }
  const grupos = analitico(e, d);
  const soma = somaDe(grupos);
  f.add(
    "D100",
    operacao,
    emitente,
    parteDe(d, e.cnpj).doc,
    "57",
    t?.tipo === "1" ? "06" : "00", // 06: documento complementar
    serieCte(d),
    "",
    d.numero,
    d.chave,
    data(d.emissao),
    data(d.emissao), // ponytail: acquisition date unknown, emission used
    t?.tipo ?? "0",
    // CHV_CTE_REF: only for a substituto (TP_CT-e 3), which is not imported.
    "",
    vl(d.total),
    vl(0),
    t?.frete ?? "2",
    vl(d.total),
    vl(soma("base")),
    vl(soma("icms")),
    vl(naoTributado(d, soma("base"))),
    "",
    "",
    // CT-e imported before 0036 have no route: import the XML again.
    t?.origem ?? "",
    t?.destino ?? "",
  );
  for (const g of grupos.values()) {
    f.add(
      "D190",
      g.cst,
      g.cfop,
      aliq(g.aliq),
      vl(g.opr),
      vl(g.base),
      vl(g.icms),
      // VL_RED_BC: the reduced part of the base (CST x20 and x70).
      vl(/^\d(20|70)$/.test(g.cst) ? g.opr - g.base : 0),
      "",
    );
  }
}

/**
 * COD_VER by year (Tabela 3.1.1 do Guia Prático): 019 for 2025, 020 for 2026,
 * 021 from 2027 (NT 2026.001: CNPJ of 0000/0100/0150 becomes C, so an
 * alphanumeric CNPJ is written as it is).
 * ponytail: later years repeat the last known version; update yearly.
 * ponytail: leiaute 020 (2026) still types those CNPJ fields as N; an
 * alphanumeric CNPJ in a 2026 file goes out as it is, for the PVA to judge.
 */
const versaoIcms = (mes: string) =>
  mes < "2025-01"
    ? "018"
    : mes < "2026-01"
      ? "019"
      : mes < "2027-01"
        ? "020"
        : "021";

/**
 * E116 COD_REC: the state's revenue code for ICMS of the regime normal,
 * own operations, of a company that is not industrial (IND_ATIV 1), from
 * each UF's table in the PVA (REC_REF_OBRIGACAO, Guia Prático 5.4).
 * ponytail: UFs whose table splits it by activity in a way the app cannot
 * tell (MG, RS, AC), and RR, which has no table in the PVA 6.2.1, are left
 * out: the file goes without it and the download warns, for the accountant
 * to fill it in the PVA. Only SP was validated in the PVA: every other UF
 * gets a warning to confirm the code.
 */
export const codigoReceitaIcms: Record<string, string> = {
  AL: "13170",
  AM: "1317",
  AP: "1111",
  BA: "0759",
  CE: "1015",
  DF: "1317",
  ES: "121-0",
  GO: "108",
  MA: "101",
  MS: "310",
  MT: "1112",
  PA: "1131",
  PB: "1101",
  PE: "0051",
  PI: "113000",
  PR: "1015",
  RJ: "0213",
  RN: "1210",
  RO: "1212",
  SC: "144910014",
  SE: "0101",
  SP: "046-2",
  TO: "110",
};

/**
 * EFD ICMS/IPI of the month. `icms` is the month's ICMS line of the apuração,
 * so E110 matches what the app shows and launches.
 * ponytail: profile A and IND_ATIV 1 (not industrial): no IPI apuração (E500)
 * and no bloco K; E116 leaves COD_REC empty (state revenue code).
 */
export function efdIcmsIpi(
  e: EmpresaSped,
  mes: string,
  docs: DocSped[],
  icms: LinhaApuracao,
  vencimento: string,
) {
  const p = periodo(mes);
  const f = new Arquivo();
  // NFS-e are ISS, not ICMS: they stay out of this file.
  const ctes = docs.filter(ehCte);
  const nfes = docs.filter((d) => !ehCte(d) && !ehNfse(d));
  // C170 only for third-party notes: own NF-e/NFC-e go as C100 + C190.
  const comItens = nfes.filter((d) => !d.cancelada && !proprio(d, e.cnpj));
  f.add(
    "0000",
    versaoIcms(mes),
    "0",
    p.ini,
    p.fim,
    txt(e.nome).slice(0, 100),
    e.cnpj,
    "",
    e.uf ?? "",
    e.inscricaoEstadual ?? "",
    e.codigoMunicipio ?? "",
    "",
    "",
    "A",
    "1",
  );
  f.abre("0", true);
  f.add(
    "0005",
    txt(e.nome).slice(0, 60),
    e.cep ?? "",
    txt(e.endereco),
    txt(e.numero) || "S/N",
    "",
    txt(e.bairro),
    "",
    "",
    txt(e.contadorEmail),
  );
  registro0100(f, e);
  registros0150a0200(f, e, [...nfes, ...ctes], comItens, false);
  f.fecha("0");
  f.vazio("B");
  f.abre("C", nfes.length > 0);
  for (const d of nfes) {
    registrosC100(
      f,
      e,
      d,
      comItens.includes(d)
        ? (i, n) => [...c170Base(e, d, i, n), ...Array(14).fill("")]
        : null,
      true,
    );
  }
  f.fecha("C");
  f.abre("D", ctes.length > 0);
  for (const d of ctes) registrosD100Icms(f, e, d);
  f.fecha("D");
  f.abre("E", true);
  f.add("E100", p.ini, p.fim);
  f.add(
    "E110",
    vl(icms.debito),
    vl(0),
    vl(0),
    vl(0),
    vl(icms.credito),
    vl(0),
    vl(0),
    vl(0),
    vl(icms.saldoAnterior),
    vl(icms.aRecolher),
    vl(0),
    vl(icms.aRecolher),
    vl(icms.saldoCredor),
    vl(0),
  );
  if (icms.aRecolher > 0) {
    f.add(
      "E116",
      "000",
      vl(icms.aRecolher),
      data(vencimento),
      codigoReceitaIcms[e.uf ?? ""] ?? "",
      "",
      "",
      "",
      "",
      p.mmaaaa,
    );
  }
  f.fecha("E");
  f.vazio("G");
  f.vazio("H");
  f.vazio("K");
  f.abre("1", true);
  f.add("1010", ...Array(13).fill("N"));
  f.fecha("1");
  return f.texto();
}

// --- EFD-Contribuições ------------------------------------------------------

/**
 * EFD-Contribuições of the month (Presumido: cumulative; Real: non-cumulative).
 * `totais` is the month's TotaisMes and `pis`/`cofins` its apuração lines, so
 * M200/M600 match what the app launches.
 */
export function efdContribuicoes(
  e: EmpresaSped,
  mes: string,
  docs: DocSped[],
  totais: TotaisMes,
  pis: LinhaApuracao,
  cofins: LinhaApuracao,
) {
  if (e.regime !== "presumido" && e.regime !== "real") {
    throw new Error("Regime sem EFD-Contribuições própria (Simples/MEI)");
  }
  const real = e.regime === "real";
  const taxa = PIS_COFINS[e.regime];
  /** VL_PIS and VL_COFINS of a C170. */
  const pisCofinsItem = (d: DocSped, i: ItemSped) => {
    const { base } = cstPisCofins(d, i, real);
    return {
      pis: Math.round(base * taxa.pis),
      cofins: Math.round(base * taxa.cofins),
    };
  };
  /** COD_CTA by side of the operation (see 0500). */
  const conta = (lado: DocSped["lado"]) =>
    (lado === "saida" ? e.contaContabilReceita : e.contaContabilCompras) ?? "";
  const p = periodo(mes);
  const f = new Arquivo();
  const nfses = docs.filter(ehNfse);
  const ctes = docs.filter(ehCte);
  const nfes = docs.filter((d) => !ehCte(d) && !ehNfse(d));
  const validos = nfes.filter((d) => !d.cancelada);
  const servicos = nfses.filter((d) => !d.cancelada);
  // CT-e that go in bloco D (see there).
  const creditaveis = (d: DocSped) =>
    d.itens.filter((i) => cstPisCofins(d, i, real).base > 0);
  const tomados = ctes.filter(
    (d) => !d.cancelada && !proprio(d, e.cnpj) && creditaveis(d).length > 0,
  );
  const prestados = ctes.filter((d) => !d.cancelada && proprio(d, e.cnpj));
  /** PIS and COFINS fields of a base under a CST (as in C170). */
  const tributo = (base: number, t: number) => ({
    aliq: base ? aliq4(t) : "",
    valor: base ? Math.round(base * t) : 0,
  });

  f.add(
    "0000",
    "006",
    "0",
    "",
    "",
    p.ini,
    p.fim,
    txt(e.nome).slice(0, 100),
    e.cnpj,
    e.uf ?? "",
    e.codigoMunicipio ?? "",
    "",
    "00",
    "2",
  );
  f.abre("0", true);
  registro0100(f, e);
  // 0110: 1 non-cumulative / 2 cumulative; Presumido on accrual, detailed (9).
  f.add("0110", real ? "1" : "2", real ? "1" : "", "1", real ? "" : "9");
  // Nothing for blocos A, C, D, F and I: 0120 says why (Tabela de motivos
  // de dispensa, 04: no operations generating revenue or credit).
  if (!nfses.length && !nfes.length && !tomados.length && !prestados.length)
    f.add("0120", p.mmaaaa, "04");
  f.add(
    "0140",
    "",
    txt(e.nome).slice(0, 100),
    e.cnpj,
    e.uf ?? "",
    e.inscricaoEstadual === "ISENTO" ? "" : (e.inscricaoEstadual ?? ""),
    e.codigoMunicipio ?? "",
    "",
    "",
  );
  // One code space for 0200: products (C170) and services (A170).
  const produtos = new Set(
    validos.flatMap((d) => d.itens.map((i) => txt(codItem(d, i, e.cnpj)))),
  );
  const codServ = (d: DocSped) => codServico(d, e.cnpj, produtos);
  registros0150a0200(f, e, docs, validos, true, servicos, codServ);
  // 0500: every COD_CTA used must be in the plano de contas. ponytail: one
  // revenue account (04, resultado) and one for purchases, taken as stock
  // (01, ativo) since items go as goods for resale (TIPO_ITEM 00); the
  // accountant splits services tomados or other natures in the PVA.
  const contas = [
    [e.contaContabilReceita, "04", "Receitas de vendas e servicos"],
    [e.contaContabilCompras, "01", "Compras de mercadorias e servicos"],
  ] as const;
  // One 0500 per COD_CTA: the PVA refuses a repeated one. ponytail: the same
  // account for both keeps the revenue nature; the pendência warns.
  const feitas = new Set<string>();
  for (const [cod, nat, nome] of contas) {
    if (!cod || feitas.has(cod)) continue;
    feitas.add(cod);
    f.add("0500", p.ini, nat, "A", cod.split(".").length, cod, nome, "", "");
  }
  f.fecha("0");

  // Bloco A: NFS-e prestadas (IND_OPER 1) and tomadas (0), one A170 each.
  // Prestadas: CST 01 on the service net of unconditional discounts, the
  // same revenue the apuração puts in M210. Tomadas: CST 70, since the
  // apuração takes no credit on services (Lei 10.833/03 art. 3 II needs
  // them to be insumos; the accountant decides that).
  f.abre("A", nfses.length > 0);
  if (nfses.length) f.add("A010", e.cnpj);
  for (const d of nfses) {
    const oper = d.lado === "saida" ? 1 : 0;
    const emit = proprio(d, e.cnpj) ? 0 : 1;
    if (d.cancelada) {
      f.add(
        "A100",
        oper,
        emit,
        "",
        "02",
        d.serie,
        "",
        d.numero,
        "", // COD_SIT 02: only SIT, OPER, EMIT, PART, SER, SUB and NUM_DOC
        ...Array(12).fill(""),
      );
      continue;
    }
    const s = d.servico ?? {
      codigo: "",
      descricao: "",
      valor: d.total,
      desconto: 0,
      iss: 0,
      pisRetido: 0,
      cofinsRetido: 0,
    };
    const prestada = d.lado === "saida";
    const base = prestada ? s.valor - s.desconto : 0;
    const pisS = tributo(base, taxa.pis);
    const cofinsS = tributo(base, taxa.cofins);
    const cst = prestada ? "01" : "70";
    f.add(
      "A100",
      oper,
      emit,
      parteDe(d, e.cnpj).doc,
      "00",
      d.serie,
      "",
      d.numero,
      d.chave,
      // DT_DOC: the issue date; NFS-e imported before it was read (0037)
      // fall back to the competência.
      data(s.emitida ?? d.emissao),
      data(d.emissao), // DT_EXE_SERV: the competência
      vl(s.valor),
      "1", // IND_PGTO: a prazo (payment terms are not read)
      vl(s.desconto),
      vl(base),
      vl(pisS.valor),
      vl(base),
      vl(cofinsS.valor),
      vl(s.pisRetido),
      vl(s.cofinsRetido),
      vl(s.iss),
    );
    f.add(
      "A170",
      1,
      txt(codServ(d)),
      txt(s.descricao),
      vl(s.valor),
      vl(s.desconto),
      "",
      prestada ? "" : "0", // IND_ORIG_CRED of an acquisition: mercado interno
      cst,
      vl(base),
      pisS.aliq,
      vl(pisS.valor),
      cst,
      vl(base),
      cofinsS.aliq,
      vl(cofinsS.valor),
      conta(d.lado),
      "",
    );
  }
  f.fecha("A");

  f.abre("C", nfes.length > 0);
  if (nfes.length) f.add("C010", e.cnpj, "2"); // 2: item by item (C100/C170)
  for (const d of nfes) {
    registrosC100(
      f,
      e,
      d,
      (i, n) => {
        const { cst, base } = cstPisCofins(d, i, real);
        const r = (t: number) => (base ? aliq4(t) : "");
        const { pis, cofins } = pisCofinsItem(d, i);
        return [
          ...c170Base(e, d, i, n),
          cst,
          vl(base),
          r(taxa.pis),
          "",
          "",
          vl(pis),
          cst,
          vl(base),
          r(taxa.cofins),
          "",
          "",
          vl(cofins),
          conta(d.lado),
        ];
      },
      false,
      {
        pis: d.itens.reduce((t, i) => t + pisCofinsItem(d, i).pis, 0),
        cofins: d.itens.reduce((t, i) => t + pisCofinsItem(d, i).cofins, 0),
      },
    );
  }
  f.fecha("C");

  // Bloco D: CT-e taken with credit (D100/D101/D105: the freight credit the
  // apuração takes in the Real; the Guia keeps D100 to acquisitions with
  // credit, so the Presumido lists none) and issued (D200/D201/D205).
  // ponytail: cancelled own CT-e stay out (no contribution); one D200 per
  // CT-e instead of daily ranges, which the Guia allows.
  f.abre("D", tomados.length + prestados.length > 0);
  if (tomados.length + prestados.length) f.add("D010", e.cnpj);
  for (const d of tomados) {
    const grupos = analitico(e, d);
    const soma = somaDe(grupos);
    const t = d.transporte;
    f.add(
      "D100",
      "0",
      "1",
      parteDe(d, e.cnpj).doc,
      "57",
      t?.tipo === "1" ? "06" : "00",
      serieCte(d),
      "",
      d.numero,
      d.chave,
      data(d.emissao),
      data(d.emissao),
      t?.tipo ?? "0",
      "", // CHV_CTE_REF: left blank in the EFD-Contribuições
      vl(d.total),
      vl(0),
      t?.frete ?? "2",
      vl(d.total),
      vl(soma("base")),
      vl(soma("icms")),
      vl(naoTributado(d, soma("base"))),
      "",
      conta("entrada"),
    );
    // The company as remetente (CIF) pays the freight of its own sale:
    // IND_NAT_FRT 0, NAT_BC_CRED 07 (Tabela 4.3.7). Otherwise freight on a
    // purchase: IND_NAT_FRT 2, NAT_BC_CRED 01, part of the goods' cost.
    const venda = freteNaVenda(d);
    for (const i of creditaveis(d)) {
      const { cst, base } = cstPisCofins(d, i, real);
      for (const [reg, t] of [
        ["D101", taxa.pis],
        ["D105", taxa.cofins],
      ] as const) {
        const tr = tributo(base, t);
        f.add(
          reg,
          venda ? "0" : "2",
          vl(i.valor),
          cst,
          venda ? "07" : "01",
          vl(base),
          tr.aliq,
          vl(tr.valor),
          conta("entrada"),
        );
      }
    }
  }
  for (const d of prestados) {
    for (const i of d.itens) {
      const { cst, base } = cstPisCofins(d, i, real);
      f.add(
        "D200",
        "57",
        d.transporte?.tipo === "1" ? "06" : "00",
        serieCte(d),
        "",
        d.numero,
        d.numero,
        i.cfop,
        data(d.emissao),
        vl(i.valor),
        vl(0),
      );
      for (const [reg, t] of [
        ["D201", taxa.pis],
        ["D205", taxa.cofins],
      ] as const) {
        const tr = tributo(base, t);
        f.add(
          reg,
          cst,
          vl(i.valor),
          vl(base),
          tr.aliq,
          vl(tr.valor),
          conta("saida"),
        );
      }
    }
  }
  f.fecha("D");

  // F600: PIS/COFINS withheld on the NFS-e prestadas, one per fonte
  // pagadora (Lei 10.833/03 art. 30), matching VL_RET of M200/M600.
  // ponytail: IND_NAT_RET 03 (PJ de direito privado), COD_REC 5952 and
  // DT_RET = the latest competência of that tomador: the payment date is not
  // read; public bodies (01/02) need the accountant.
  const fontes = new Map<
    string,
    { dt: string; base: number; pis: number; cofins: number }
  >();
  for (const d of servicos) {
    const s = d.servico;
    if (d.lado !== "saida" || !s || s.pisRetido + s.cofinsRetido === 0)
      continue;
    const cnpj = d.destinatarioDocumento;
    const x = fontes.get(cnpj) ?? { dt: d.emissao, base: 0, pis: 0, cofins: 0 };
    if (d.emissao > x.dt) x.dt = d.emissao;
    x.base += s.valor;
    x.pis += s.pisRetido;
    x.cofins += s.cofinsRetido;
    fontes.set(cnpj, x);
  }
  f.abre("F", fontes.size > 0);
  if (fontes.size) f.add("F010", e.cnpj);
  for (const [cnpj, x] of fontes) {
    f.add(
      "F600",
      "03",
      data(x.dt),
      vl(x.base),
      vl(x.pis + x.cofins),
      "5952",
      real ? "0" : "1",
      cnpj,
      vl(x.pis),
      vl(x.cofins),
      "0", // IND_DEC 0: the company is the beneficiary
    );
  }
  f.fecha("F");
  f.vazio("I");

  f.abre("M", true);
  // Same bases as apurar(): sales net of returns, plus credit reversals.
  const bruta = totais.saida.receita;
  // VL_REC_BRT is gross: the A170 VL_ITEM before the unconditional discounts
  // the base already left out (Lei 9.718/98 art. 3 §2 I).
  const descontos = servicos
    .filter((d) => d.lado === "saida")
    .reduce((t, d) => t + (d.servico?.desconto ?? 0), 0);
  const creditavel = totais.entrada.base - totais.saida.devolucao;
  const estorno = real ? Math.max(0, -creditavel) : 0;
  // M105 sums the CST 50 bases of the documents; purchase returns do not
  // lower it but come off the credit as an adjustment (M110, code 06).
  const baseCredito = real ? totais.entrada.base : 0;
  const baseFreteVenda = tomados
    .filter(freteNaVenda)
    .flatMap((d) => d.itens.map((i) => cstPisCofins(d, i, real).base))
    .reduce((a, b) => a + b, 0);
  const reducao = Math.min(totais.entrada.devolucao, bruta);
  const baseDebito = bruta - reducao + estorno;
  const contribuicao = (
    t: LinhaApuracao,
    rate: number,
    reg: {
      cred: string;
      det: string;
      ajCred: string;
      cons: string;
      rec: string;
      ajDet: string;
      aj: string;
    },
    darf: { nc: string; cum: string },
  ) => {
    const desc = Math.min(t.credito, t.debito);
    // Real: the carried balance is credit (VL_TOT_CRED_DESC_ANT). Presumido
    // has no credit, so it is withholding carried over: a retention.
    const descAnt = real ? Math.min(t.saldoAnterior, t.debito - desc) : 0;
    const devido = t.debito - desc - descAnt;
    // Withheld by tomadores of NFS-e (A100 VL_PIS_RET/VL_COFINS_RET): an
    // advance of the month's tax (Lei 10.833/03 art. 30 and 36), so
    // devido - retido = what the apuração launches.
    const retido = devido - t.aRecolher;
    if (baseCredito > 0) {
      const bruto = Math.round(baseCredito * rate);
      // What the purchase returns took off (the apuração nets them first).
      const estornoCredito = bruto - t.credito;
      f.add(
        reg.cred,
        "101",
        "0",
        vl(baseCredito),
        aliq4(rate),
        "",
        "",
        vl(bruto),
        vl(0),
        vl(estornoCredito),
        vl(0),
        vl(t.credito),
        desc === t.credito ? "0" : "1",
        vl(desc),
        vl(t.credito - desc),
      );
      // By NAT_BC_CRED, as the D101/D105 give it: 07 for freight on sales,
      // 01 for the rest (goods for resale, freight on purchases).
      const nat07 = Math.min(baseFreteVenda, baseCredito);
      for (const [nat, base] of [
        ["01", baseCredito - nat07],
        ["07", nat07],
      ] as const) {
        if (base > 0)
          f.add(
            reg.det,
            nat,
            "50",
            vl(base),
            vl(0),
            vl(base),
            vl(base),
            "",
            "",
            "",
          );
      }
      // Credit reversal of purchase returns (Tabela 4.3.8, 06: estorno).
      if (estornoCredito > 0)
        f.add(
          reg.ajCred,
          "0",
          vl(estornoCredito),
          "06",
          "",
          "Estorno de creditos: devolucoes de compras",
          p.ini,
        );
    }
    // ponytail: credit carried from earlier months goes in VL_TOT_CRED_DESC_ANT
    // without its bloco 1 control (1100/1500); the accountant fills it in.
    // ponytail: withholding carried from earlier months has no 1300/1700
    // control; the accountant fills it in.
    f.add(
      reg.cons,
      vl(real ? t.debito : 0),
      vl(real ? desc : 0),
      vl(descAnt),
      vl(real ? devido : 0),
      vl(real ? retido : 0),
      vl(0),
      vl(real ? t.aRecolher : 0),
      vl(real ? 0 : t.debito),
      vl(real ? 0 : retido),
      vl(0),
      vl(real ? 0 : t.aRecolher),
      vl(t.aRecolher),
    );
    // DARF codes: PIS 6912/8109, COFINS 5856/2172 (non-cumulative/cumulative).
    if (t.aRecolher > 0)
      f.add(
        reg.rec,
        real ? "08" : "12",
        real ? darf.nc : darf.cum,
        vl(t.aRecolher),
      );
    if (baseDebito > 0) {
      f.add(
        reg.ajDet,
        real ? "01" : "51",
        vl(bruta + descontos),
        vl(bruta + estorno),
        vl(0),
        vl(reducao),
        vl(baseDebito),
        aliq4(rate),
        "",
        "",
        vl(t.debito),
        vl(0),
        vl(0),
        vl(0),
        vl(0),
        vl(t.debito),
      );
      // Sales returns reduce the base (Tabela 4.3.18, code 02).
      if (reducao > 0)
        f.add(
          reg.aj,
          "0",
          vl(reducao),
          "02",
          "",
          "Devolucoes de vendas",
          p.fim,
          "",
          e.cnpj,
          "",
        );
    }
  };
  contribuicao(
    pis,
    taxa.pis,
    {
      cred: "M100",
      det: "M105",
      ajCred: "M110",
      cons: "M200",
      rec: "M205",
      ajDet: "M210",
      aj: "M215",
    },
    { nc: "691201", cum: "810902" },
  );
  contribuicao(
    cofins,
    taxa.cofins,
    {
      cred: "M500",
      det: "M505",
      ajCred: "M510",
      cons: "M600",
      rec: "M605",
      ajDet: "M610",
      aj: "M615",
    },
    { nc: "585601", cum: "217201" },
  );
  f.fecha("M");
  f.vazio("P");
  f.vazio("1");
  return f.texto();
}

/**
 * CST of PIS/COFINS by what the item means for the apuração: 01 taxed sale,
 * 49 other exits, 50 credited purchase (Real), 70 purchase without credit,
 * 98 other entries (sales returns, reducing the base in M215).
 */
function cstPisCofins(d: DocSped, i: ItemSped, real: boolean) {
  const classe = classeDe(d, i);
  const base = noTotal(i) ? i.valor : 0;
  if (d.lado === "saida") {
    return classe === "receita" ? { cst: "01", base } : { cst: "49", base: 0 };
  }
  if (classe === "credito")
    return real ? { cst: "50", base } : { cst: "70", base: 0 };
  return { cst: "98", base: 0 };
}
