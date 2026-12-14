// SPED text files from the month's imported NF-e: EFD ICMS/IPI (Ato COTEPE/ICMS
// 44/2018 and Guia Prático) and EFD-Contribuições (IN RFB 1.252/2012 and its
// Guia Prático). Pipe-separated lines, Latin-1, CRLF.
// Out of scope: transmission and digital signature (the PVA does both).

import type { RegimeTributario } from "./cnpj";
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
};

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
  ],
  contribuicoes: [
    "uf",
    "codigoMunicipio",
    "contadorNome",
    "contadorCpf",
    "contadorCrc",
    "contadorEmail",
  ],
};

/** Company fields the file needs and that are still empty. */
export function camposFaltando(empresa: EmpresaSped, arquivo: ArquivoSped) {
  const faltam = obrigatorios[arquivo].filter((k) => !empresa[k]);
  // The EFD ICMS/IPI is for ICMS taxpayers: a registered IE, not "ISENTO".
  if (arquivo === "icms-ipi" && empresa.inscricaoEstadual === "ISENTO") {
    faltam.push("inscricaoEstadual");
  }
  return faltam as Exclude<keyof EmpresaSped, "nome" | "cnpj" | "regime">[];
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
    "",
  );
}

function registros0150a0200(
  f: Arquivo,
  e: EmpresaSped,
  docs: DocSped[],
  comItens: DocSped[],
  contribuicoes: boolean,
) {
  const partes = new Map<string, DocSped>();
  for (const d of docs.filter(temParte)) {
    const p = parteDe(d, e.cnpj);
    if (p.doc && !partes.has(p.doc)) partes.set(p.doc, d);
  }
  for (const [doc, d] of partes) {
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
  for (const u of unidades) f.add("0190", u, u);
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
}

/** C100 with its C170 (when given) and C190, consistent with each other. */
function registrosC100(
  f: Arquivo,
  e: EmpresaSped,
  d: DocSped,
  c170: ((i: ItemSped, n: number) => (string | number)[]) | null,
  c190: boolean,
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
  type G = {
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
  const grupos = new Map<string, G>();
  for (const i of d.itens) {
    const ic = icmsDoItem(d, i);
    const g: G = {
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
  const soma = (k: keyof G) =>
    [...grupos.values()].reduce((s, g) => s + (g[k] as number), 0);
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
    vl(d.pis),
    vl(d.cofins),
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
 * COD_VER by year (Tabela 3.1.1 do Guia Prático): 019 for 2025, 020 for 2026.
 * ponytail: later years repeat the last known version; update yearly.
 */
const versaoIcms = (mes: string) =>
  mes < "2025-01" ? "018" : mes < "2026-01" ? "019" : "020";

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
  // C170 only for third-party notes: own NF-e/NFC-e go as C100 + C190.
  const comItens = docs.filter((d) => !d.cancelada && !proprio(d, e.cnpj));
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
  registros0150a0200(f, e, docs, comItens, false);
  f.fecha("0");
  f.vazio("B");
  f.abre("C", docs.length > 0);
  for (const d of docs) {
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
  f.vazio("D");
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
      "",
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
  const p = periodo(mes);
  const f = new Arquivo();
  const validos = docs.filter((d) => !d.cancelada);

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
  registros0150a0200(f, e, docs, validos, true);
  f.fecha("0");
  f.vazio("A");

  f.abre("C", docs.length > 0);
  if (docs.length) f.add("C010", e.cnpj, "2"); // 2: item by item (C100/C170)
  for (const d of docs) {
    registrosC100(
      f,
      e,
      d,
      (i, n) => {
        const { cst, base } = cstPisCofins(d, i, real);
        const v = (r: number) => (base ? Math.round(base * r) : 0);
        const r = (t: number) => (base ? aliq4(t) : "");
        return [
          ...c170Base(e, d, i, n),
          cst,
          vl(base),
          r(taxa.pis),
          "",
          "",
          vl(v(taxa.pis)),
          cst,
          vl(base),
          r(taxa.cofins),
          "",
          "",
          vl(v(taxa.cofins)),
          "",
        ];
      },
      false,
    );
  }
  f.fecha("C");
  f.vazio("D");
  f.vazio("F");
  f.vazio("I");

  f.abre("M", true);
  // Same bases as apurar(): sales net of returns, plus credit reversals.
  const bruta = totais.saida.receita;
  const creditavel = totais.entrada.base - totais.saida.devolucao;
  const estorno = real ? Math.max(0, -creditavel) : 0;
  const baseCredito = real ? Math.max(0, creditavel) : 0;
  const reducao = Math.min(totais.entrada.devolucao, bruta);
  const baseDebito = bruta - reducao + estorno;
  const contribuicao = (
    t: LinhaApuracao,
    rate: number,
    reg: {
      cred: string;
      det: string;
      cons: string;
      rec: string;
      ajDet: string;
      aj: string;
    },
    darf: { nc: string; cum: string },
  ) => {
    const desc = Math.min(t.credito, t.debito);
    const descAnt = Math.min(t.saldoAnterior, t.debito - desc);
    if (real && t.credito > 0) {
      f.add(
        reg.cred,
        "101",
        "0",
        vl(baseCredito),
        aliq4(rate),
        "",
        "",
        vl(t.credito),
        vl(0),
        vl(0),
        vl(0),
        vl(t.credito),
        desc === t.credito ? "0" : "1",
        vl(desc),
        vl(t.credito - desc),
      );
      // NAT_BC_CRED 01: goods bought for resale.
      f.add(
        reg.det,
        "01",
        "50",
        vl(baseCredito),
        vl(0),
        vl(baseCredito),
        vl(baseCredito),
        "",
        "",
        "",
      );
    }
    // ponytail: credit carried from earlier months goes in VL_TOT_CRED_DESC_ANT
    // without its bloco 1 control (1100/1500); the accountant fills it in.
    f.add(
      reg.cons,
      vl(real ? t.debito : 0),
      vl(real ? desc : 0),
      vl(real ? descAnt : 0),
      vl(real ? t.aRecolher : 0),
      vl(0),
      vl(0),
      vl(real ? t.aRecolher : 0),
      vl(real ? 0 : t.debito),
      vl(0),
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
        vl(bruta),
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
