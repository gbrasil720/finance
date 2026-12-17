// NF-e (modelo 55/65) and CT-e (modelo 57) XML reader: the authorized
// nfeProc/cteProc file the issuer sends, and the cancellation event
// (procEventoNFe/procEventoCTe 110111).

import { normalizeCnpj } from "./cnpj";
import { centavosDe } from "./ofx";

/**
 * Access key: the issuer's CNPJ sits in it, so it may carry letters since
 * jul/2026 (NT Conjunta 2025.001, CNPJ alfanumérico).
 */
export const CHAVE = /^[0-9A-Z]{44}$/;

/**
 * The issuer's CNPJ inside a NF-e (modelo 55) access key; null when the key
 * is malformed or its check digit (modulo 11, letters as ASCII - 48) is
 * wrong. Layout: cUF 2, AAMM 4, CNPJ 14, mod 2, série 3, nNF 9, tpEmis 1,
 * cNF 8, cDV 1.
 */
export function emitenteDaChave(chave: string) {
  if (!CHAVE.test(chave) || chave.slice(20, 22) !== "55") return null;
  let soma = 0;
  for (let i = 42, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1)
    soma += (chave.charCodeAt(i) - 48) * peso;
  const resto = soma % 11;
  return chave[43] === String(resto < 2 ? 0 : 11 - resto)
    ? chave.slice(6, 20)
    : null;
}

export type ItemNfe = {
  n: number;
  descricao: string;
  ncm: string;
  cfop: string;
  cst: string; // ICMS CST (2 digits) or CSOSN (3 digits, Simples)
  origem: string; // orig (0-8)
  codigo: string; // cProd
  unidade: string; // uCom
  quantidade: string; // qCom, dot decimal
  valor: number; // vProd, centavos
  incluiTotal: boolean; // indTot
  baseIcms: number;
  aliqIcms: number; // pICMS, hundredths of %
  icms: number;
  baseIcmsSt: number;
  icmsSt: number;
  ipi: number;
  pis: number;
  cofins: number;
  // IBS/CBS (LC 214/2025, NT 2025.002 group IBSCBS); rates in percent.
  ibsCbsBase: number;
  pIbsUf: number;
  pIbsMun: number;
  pCbs: number;
  ibs: number;
  cbs: number;
};

/** The party's registration, read for SPED 0150. */
export type Cadastro = {
  ie: string;
  uf: string;
  codigoMunicipio: string;
  codigoPais: string; // BACEN, 5 digits
  endereco: string;
  numero: string;
  bairro: string;
};
type Parte = { documento: string; nome: string; cadastro: Cadastro };

/** CT-e route and contract, read for SPED D100. */
export type Transporte = {
  origem: string; // cMunIni, IBGE
  destino: string; // cMunFim
  tipo: "0" | "1"; // tpCTe: normal or complemento
  // IND_FRT by who takes the service: 0 remetente (CIF), 1 destinatário
  // (FOB), 2 someone else (expedidor, recebedor, toma4).
  frete: "0" | "1" | "2";
};

export type Nfe = {
  chave: string;
  modelo: string;
  serie: string;
  numero: string;
  emissao: string; // YYYY-MM-DD
  saida: boolean; // tpNF = 1, from the issuer's side
  emitente: Parte;
  destinatario: Parte;
  total: number; // vNF
  produtos: number; // vProd
  baseIcms: number;
  icms: number;
  icmsSt: number;
  ipi: number;
  pis: number;
  cofins: number;
  ibs: number; // IBSCBSTot
  cbs: number;
  itens: ItemNfe[];
  transporte?: Transporte; // CT-e only
};

export type LeituraNfe =
  | { tipo: "nfe"; nfe: Nfe }
  | { tipo: "cancelamento"; chave: string };

const decodificar = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

// Linear scan (indexOf and sticky-free global regexes with bounded parts):
// an uploaded file must not make a backtracking regex run for minutes.
type Bloco = { attrs: string; corpo: string };

/** Elements named `nome` (namespace prefix allowed), in order, not nested. */
export function blocos(
  texto: string,
  nome: string,
  limite = Number.POSITIVE_INFINITY,
) {
  const abre = new RegExp(`<(?:\\w{1,10}:)?${nome}(?=[\\s>/])`, "g");
  const fecha = new RegExp(`</(?:\\w{1,10}:)?${nome}>`, "g");
  const out: Bloco[] = [];
  while (out.length < limite) {
    const a = abre.exec(texto);
    if (!a) break;
    const gt = texto.indexOf(">", a.index);
    if (gt < 0) break;
    fecha.lastIndex = gt;
    const f = fecha.exec(texto);
    if (!f) break;
    out.push({
      attrs: texto.slice(a.index, gt),
      corpo: texto.slice(gt + 1, f.index),
    });
    abre.lastIndex = f.index + f[0].length;
  }
  return out;
}

export const primeiro = (texto: string, nome: string) =>
  blocos(texto, nome, 1)[0];
export const bloco = (texto: string, nome: string) =>
  primeiro(texto, nome)?.corpo ?? "";

/** Text of the first element `nome`; "" when absent or not plain text. */
export const tag = (b: string, nome: string) => {
  const t = bloco(b, nome);
  return t.includes("<") ? "" : decodificar(t).trim();
};

export const valor = (b: string, nome: string) => {
  const t = tag(b, nome);
  if (!t) return 0;
  const n = centavosDe(t);
  if (n === null || n < 0 || n > 1e15) {
    throw new Error(`Valor inválido em ${nome}`);
  }
  return n;
};

/** CNPJ (letters kept: IN RFB 2.229/2024) or CPF, normalized. */
export const documento = (b: string) =>
  normalizeCnpj(tag(b, "CNPJ") || tag(b, "CPF"));

/** pICMS "18.0000" as hundredths of a percent (1800). */
const aliquota = (b: string, nome: string) => {
  const t = tag(b, nome);
  if (!t) return 0;
  if (!/^\d{1,3}(\.\d{1,4})?$/.test(t))
    throw new Error(`Valor inválido em ${nome}`);
  return Math.round(Number(t) * 100);
};

const quantidade = (t: string) => (/^\d{1,11}(\.\d{1,4})?$/.test(t) ? t : "0");

function parte(b: string, endereco: string): Parte {
  const end = bloco(b, endereco);
  const pais = tag(end, "cPais").replace(/\D/g, "");
  return {
    documento: documento(b),
    nome: tag(b, "xNome"),
    cadastro: {
      ie: tag(b, "IE").slice(0, 14),
      uf: tag(end, "UF").slice(0, 2),
      codigoMunicipio: tag(end, "cMun").slice(0, 7),
      codigoPais: (pais || "1058").padStart(5, "0").slice(-5),
      endereco: tag(end, "xLgr").slice(0, 60),
      numero: tag(end, "nro").slice(0, 10),
      bairro: tag(end, "xBairro").slice(0, 60),
    },
  };
}

/** IBSCBS group of an item (NF-e det/imposto, CT-e imp). */
function ibsCbs(imposto: string) {
  const g = bloco(imposto, "IBSCBS");
  return {
    ibsCbsBase: valor(g, "vBC"),
    // Stored in percent (numeric 7,4), not hundredths like pICMS.
    pIbsUf: aliquota(g, "pIBSUF") / 100,
    pIbsMun: aliquota(g, "pIBSMun") / 100,
    pCbs: aliquota(g, "pCBS") / 100,
    ibs: valor(g, "vIBS"),
    cbs: valor(g, "vCBS"),
  };
}

const ibsCbsTotal = (total: string) => {
  const t = bloco(total, "IBSCBSTot");
  return { ibs: valor(bloco(t, "gIBS"), "vIBS"), cbs: valor(t, "vCBS") };
};

/** Cancellation event of a NF-e or CT-e (procEvento*, tpEvento 110111). */
function lerCancelamento(xml: string, evento: string): LeituraNfe {
  if (tag(evento, "tpEvento") !== "110111") {
    throw new Error("Evento não é cancelamento");
  }
  const ret = bloco(xml, "retEvento") || bloco(xml, "retEventoCTe");
  if (!["135", "155"].includes(tag(ret, "cStat"))) {
    throw new Error("Cancelamento sem registro da SEFAZ");
  }
  const chave = tag(evento, "chNFe") || tag(evento, "chCTe");
  if (!CHAVE.test(chave)) throw new Error("Chave de acesso inválida");
  return { tipo: "cancelamento", chave };
}

/** Reads one XML file. Throws a message in Portuguese when it is not usable. */
export function lerNfe(xml: string): LeituraNfe {
  const evento = bloco(xml, "infEvento");
  if (evento) return lerCancelamento(xml, evento);
  const cte = primeiro(xml, "infCte");
  if (cte) return lerCte(xml, cte);

  const inf = primeiro(xml, "infNFe");
  const chave = /\sId="NFe([0-9A-Z]{44})"/.exec(inf?.attrs ?? "")?.[1];
  if (!inf || !chave) throw new Error("Arquivo não é uma NF-e nem CT-e");
  const corpo = inf.corpo;
  const cStat = tag(bloco(xml, "protNFe"), "cStat");
  if (!["100", "150"].includes(cStat)) {
    throw new Error("NF-e sem autorização da SEFAZ");
  }
  const ide = bloco(corpo, "ide");
  const emissao = /^\d{4}-\d{2}-\d{2}/.exec(
    tag(ide, "dhEmi") || tag(ide, "dEmi"),
  )?.[0];
  if (!emissao) throw new Error("Data de emissão inválida");
  const emit = bloco(corpo, "emit");
  const dest = bloco(corpo, "dest");
  const tot = bloco(corpo, "ICMSTot");

  const itens = blocos(corpo, "det").map(({ attrs, corpo: det }) => {
    const n = /\snItem="(\d{1,3})"/.exec(attrs)?.[1] ?? "0";
    const prod = bloco(det, "prod");
    const icms = bloco(det, "ICMS");
    const imposto = bloco(det, "imposto");
    return {
      n: Number(n),
      descricao: tag(prod, "xProd").slice(0, 200),
      ncm: tag(prod, "NCM"),
      cfop: tag(prod, "CFOP"),
      cst: tag(icms, "CST") || tag(icms, "CSOSN"),
      origem: /^\d$/.test(tag(icms, "orig")) ? tag(icms, "orig") : "0",
      codigo: tag(prod, "cProd").slice(0, 60),
      unidade: tag(prod, "uCom").slice(0, 6),
      quantidade: quantidade(tag(prod, "qCom")),
      valor: valor(prod, "vProd"),
      incluiTotal: tag(prod, "indTot") !== "0",
      baseIcms: valor(icms, "vBC"),
      aliqIcms: aliquota(icms, "pICMS"),
      icms: valor(icms, "vICMS"),
      baseIcmsSt: valor(icms, "vBCST"),
      icmsSt: valor(icms, "vICMSST"),
      ipi: valor(bloco(det, "IPI"), "vIPI"),
      pis: valor(bloco(det, "PIS"), "vPIS"),
      cofins: valor(bloco(det, "COFINS"), "vCOFINS"),
      ...ibsCbs(imposto),
    };
  });
  if (!itens.length) throw new Error("NF-e sem itens");

  return {
    tipo: "nfe",
    nfe: {
      chave,
      modelo: tag(ide, "mod"),
      serie: tag(ide, "serie"),
      numero: tag(ide, "nNF"),
      emissao,
      saida: tag(ide, "tpNF") === "1",
      emitente: parte(emit, "enderEmit"),
      destinatario: parte(dest, "enderDest"),
      total: valor(tot, "vNF"),
      produtos: valor(tot, "vProd"),
      baseIcms: valor(tot, "vBC"),
      icms: valor(tot, "vICMS"),
      icmsSt: valor(tot, "vST"),
      ipi: valor(tot, "vIPI"),
      pis: valor(tot, "vPIS"),
      cofins: valor(tot, "vCOFINS"),
      ...ibsCbsTotal(bloco(corpo, "total")),
      itens,
    },
  };
}

/**
 * CT-e (modelo 57): one service, read as a note with a single item. The
 * tomador (who pays the freight, toma3/toma4) goes in `destinatario`, so the
 * company is the emitente (transportadora: saída) or the tomador (entrada).
 * ponytail: ICMS60 (ST by the tomador) and ICMSOutraUF are left out of the
 * ICMS (only vICMS of ICMS00/20/90 counts); the accountant handles those.
 */
function lerCte(xml: string, inf: Bloco): LeituraNfe {
  const chave = /\sId="CTe([0-9A-Z]{44})"/.exec(inf.attrs)?.[1];
  if (!chave) throw new Error("Arquivo não é um CT-e");
  const corpo = inf.corpo;
  if (!["100", "150"].includes(tag(bloco(xml, "protCTe"), "cStat"))) {
    throw new Error("CT-e sem autorização da SEFAZ");
  }
  const ide = bloco(corpo, "ide");
  if (tag(ide, "mod") !== "57") throw new Error("Documento não é CT-e (57)");
  // 0 normal, 1 complemento de valores. Anulação/substituto would count twice.
  const tipo = tag(ide, "tpCTe");
  if (tipo !== "0" && tipo !== "1") {
    throw new Error("CT-e de anulação ou substituição: lance manualmente");
  }
  const emissao = /^\d{4}-\d{2}-\d{2}/.exec(tag(ide, "dhEmi"))?.[0];
  if (!emissao) throw new Error("Data de emissão inválida");

  // toma3 (toma03 in 3.00): 0 remetente, 1 expedidor, 2 recebedor,
  // 3 destinatário. toma4: someone else, identified in the group.
  const toma4 = bloco(ide, "toma4");
  const papel = tag(bloco(ide, "toma3") || bloco(ide, "toma03"), "toma");
  if (!toma4 && !/^[0-3]$/.test(papel)) {
    throw new Error("CT-e sem tomador identificado");
  }
  const [grupo, endereco] = toma4
    ? [toma4, "enderToma"]
    : ((
        [
          ["rem", "enderReme"],
          ["exped", "enderExped"],
          ["receb", "enderReceb"],
          ["dest", "enderDest"],
        ] as const
      )[Number(papel)] ?? ["", ""]);
  const tomador = parte(toma4 || bloco(corpo, grupo), endereco);
  if (!tomador.documento) throw new Error("CT-e sem tomador identificado");
  const emit = bloco(corpo, "emit");
  const imp = bloco(corpo, "imp");
  const icms = bloco(imp, "ICMS");
  const prestacao = valor(bloco(corpo, "vPrest"), "vTPrest");
  const item: ItemNfe = {
    n: 1,
    descricao: (
      tag(ide, "natOp") || "Prestação de serviço de transporte"
    ).slice(0, 200),
    ncm: "",
    cfop: tag(ide, "CFOP"),
    cst: tag(icms, "CST"),
    origem: "0",
    codigo: "",
    unidade: "",
    quantidade: "1",
    valor: prestacao,
    incluiTotal: true,
    baseIcms: valor(icms, "vBC"),
    aliqIcms: aliquota(icms, "pICMS"),
    icms: valor(icms, "vICMS"),
    baseIcmsSt: 0,
    icmsSt: 0,
    ipi: 0,
    pis: 0,
    cofins: 0,
    ...ibsCbs(imp),
  };
  return {
    tipo: "nfe",
    nfe: {
      chave,
      modelo: "57",
      serie: tag(ide, "serie"),
      numero: tag(ide, "nCT"),
      emissao,
      saida: true,
      emitente: parte(emit, "enderEmit"),
      destinatario: tomador,
      total: prestacao,
      produtos: prestacao,
      baseIcms: item.baseIcms,
      icms: item.icms,
      icmsSt: 0,
      ipi: 0,
      pis: 0,
      cofins: 0,
      ibs: item.ibs,
      cbs: item.cbs,
      itens: [item],
      transporte: {
        origem: tag(ide, "cMunIni").slice(0, 7),
        destino: tag(ide, "cMunFim").slice(0, 7),
        tipo,
        frete: toma4 ? "2" : papel === "0" ? "0" : papel === "3" ? "1" : "2",
      },
    },
  };
}

/**
 * Side of the note for the company: issued by it (saída, or its own entrada
 * note when tpNF = 0) or addressed to it (entrada). null = not its note.
 */
export function ladoDaEmpresa(nfe: Nfe, cnpj: string) {
  if (nfe.emitente.documento === cnpj) return nfe.saida ? "saida" : "entrada";
  if (nfe.destinatario.documento === cnpj) return "entrada";
  return null;
}

/**
 * The file is a NF-e this CNPJ issued: saída, production (tpAmb 1), with
 * SEFAZ's authorization for this very key. Says nothing about who holds the
 * file (every customer has a copy): the caller must know where it came from.
 */
export function nfeEmitidaPor(xml: string, chave: string, cnpj: string) {
  if (emitenteDaChave(chave) !== cnpj) return false;
  let lido: LeituraNfe;
  try {
    lido = lerNfe(xml);
  } catch {
    return false;
  }
  const prot = bloco(xml, "protNFe");
  return (
    lido.tipo === "nfe" &&
    lido.nfe.chave === chave &&
    lido.nfe.saida &&
    lido.nfe.emitente.documento === cnpj &&
    tag(bloco(xml, "ide"), "tpAmb") === "1" &&
    tag(prot, "tpAmb") === "1" &&
    tag(prot, "chNFe") === chave
  );
}
