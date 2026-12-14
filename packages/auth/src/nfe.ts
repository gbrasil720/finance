// NF-e (modelo 55/65) XML reader: the authorized nfeProc file the issuer
// sends, and the cancellation event (procEventoNFe 110111).

import { centavosDe } from "./ofx";

export type ItemNfe = {
  n: number;
  descricao: string;
  ncm: string;
  cfop: string;
  cst: string; // ICMS CST (2 digits) or CSOSN (3 digits, Simples)
  valor: number; // vProd, centavos
  baseIcms: number;
  icms: number;
  icmsSt: number;
  ipi: number;
  pis: number;
  cofins: number;
};

export type Nfe = {
  chave: string;
  modelo: string;
  serie: string;
  numero: string;
  emissao: string; // YYYY-MM-DD
  saida: boolean; // tpNF = 1, from the issuer's side
  emitente: { documento: string; nome: string };
  destinatario: { documento: string; nome: string };
  total: number; // vNF
  produtos: number; // vProd
  baseIcms: number;
  icms: number;
  icmsSt: number;
  ipi: number;
  pis: number;
  cofins: number;
  itens: ItemNfe[];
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
function blocos(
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

const primeiro = (texto: string, nome: string) => blocos(texto, nome, 1)[0];
const bloco = (texto: string, nome: string) =>
  primeiro(texto, nome)?.corpo ?? "";

/** Text of the first element `nome`; "" when absent or not plain text. */
const tag = (b: string, nome: string) => {
  const t = bloco(b, nome);
  return t.includes("<") ? "" : decodificar(t).trim();
};

const valor = (b: string, nome: string) => {
  const t = tag(b, nome);
  if (!t) return 0;
  const n = centavosDe(t);
  if (n === null || n < 0 || n > 1e15) {
    throw new Error(`Valor inválido em ${nome}`);
  }
  return n;
};

const documento = (b: string) => tag(b, "CNPJ") || tag(b, "CPF");

/** Reads one XML file. Throws a message in Portuguese when it is not usable. */
export function lerNfe(xml: string): LeituraNfe {
  const evento = bloco(xml, "infEvento");
  if (evento) {
    if (tag(evento, "tpEvento") !== "110111") {
      throw new Error("Evento não é cancelamento de NF-e");
    }
    const ret = bloco(xml, "retEvento");
    if (!["135", "155"].includes(tag(ret, "cStat"))) {
      throw new Error("Cancelamento sem registro da SEFAZ");
    }
    const chave = tag(evento, "chNFe");
    if (!/^\d{44}$/.test(chave)) throw new Error("Chave de acesso inválida");
    return { tipo: "cancelamento", chave };
  }

  const inf = primeiro(xml, "infNFe");
  const chave = /\sId="NFe(\d{44})"/.exec(inf?.attrs ?? "")?.[1];
  if (!inf || !chave) throw new Error("Arquivo não é uma NF-e");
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
    return {
      n: Number(n),
      descricao: tag(prod, "xProd").slice(0, 200),
      ncm: tag(prod, "NCM"),
      cfop: tag(prod, "CFOP"),
      cst: tag(icms, "CST") || tag(icms, "CSOSN"),
      valor: valor(prod, "vProd"),
      incluiTotal: tag(prod, "indTot") !== "0",
      baseIcms: valor(icms, "vBC"),
      icms: valor(icms, "vICMS"),
      icmsSt: valor(icms, "vICMSST"),
      ipi: valor(bloco(det, "IPI"), "vIPI"),
      pis: valor(bloco(det, "PIS"), "vPIS"),
      cofins: valor(bloco(det, "COFINS"), "vCOFINS"),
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
      emitente: { documento: documento(emit), nome: tag(emit, "xNome") },
      destinatario: { documento: documento(dest), nome: tag(dest, "xNome") },
      total: valor(tot, "vNF"),
      produtos: valor(tot, "vProd"),
      baseIcms: valor(tot, "vBC"),
      icms: valor(tot, "vICMS"),
      icmsSt: valor(tot, "vST"),
      ipi: valor(tot, "vIPI"),
      pis: valor(tot, "vPIS"),
      cofins: valor(tot, "vCOFINS"),
      itens,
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
