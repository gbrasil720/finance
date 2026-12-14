// NFS-e of the Padrão Nacional (Sefin Nacional, leiaute 1.00): the NFSe file
// (infNFSe wrapping the DPS) and the registered cancellation events.
// Same linear reader as nfe.ts: no backtracking regex on uploaded text.

import { bloco, type Cadastro, documento, primeiro, tag, valor } from "./nfe";

/** 50 positions; the CNPJ inside may carry letters (IN RFB 2.229/2024). */
const CHAVE_NFSE = /^[0-9A-Z]{50}$/;

export type Nfse = {
  chave: string; // 50 positions after "NFS" in infNFSe Id
  numero: string; // nNFSe
  serie: string; // DPS serie
  competencia: string; // dCompet, YYYY-MM-DD: the ISS month (LC 116 art. 12)
  emissao: string; // DPS dhEmi, YYYY-MM-DD: SPED A100 DT_DOC
  // cadastro: the party's address, for SPED 0150 (no IE on an NFS-e).
  prestador: { documento: string; nome: string; cadastro: Cadastro };
  tomador: { documento: string; nome: string; cadastro: Cadastro };
  codigo: string; // cTribNac (LC 116 list item + subitem + desdobro)
  descricao: string;
  municipio: string; // cLocIncid, IBGE code of the incidence (LC 116 art. 3)
  municipioNome: string;
  valor: number; // vServ, centavos
  desconto: number; // vDescIncond: unconditional discount, out of revenue
  base: number; // vBC
  aliquota: number; // pAliqAplic in hundredths of a percent (5.00% = 500)
  iss: number; // vISSQN
  // tpRetISSQN: 1 not withheld, 2 by the tomador, 3 by the intermediário.
  retencao: "nao" | "tomador" | "intermediario";
  irrf: number;
  csll: number;
  inss: number; // vRetCP
  pis: number; // withheld only (tpRetPisCofins = 1)
  cofins: number;
  // subst/chSubstda: the NFS-e this one replaces (cancelled by substitution).
  substituida: string | null;
};

export type LeituraNfse =
  | { tipo: "nfse"; nfse: Nfse }
  | { tipo: "cancelamento"; chave: string };

const RETENCAO = { "1": "nao", "2": "tomador", "3": "intermediario" } as const;
// 101101 cancelamento; 105102 cancelamento por substituição.
const CANCELA = ["101101", "105102"];
// 100 gerada; 101 substituta; 102 decisão judicial; 103 avulsa.
const GERADA = ["100", "101", "102", "103"];

/**
 * DPS prest/toma (end/endNac) or the NFS-e emit (enderNac). ponytail: a
 * foreign party (endExt) keeps the default country (Brasil) in 0150; map its
 * ISO cPais to BACEN if an accountant needs it.
 */
const cadastro = (b: string): Cadastro => {
  const end = bloco(b, "end") || bloco(b, "enderNac");
  return {
    ie: "",
    uf: tag(end, "UF").slice(0, 2),
    codigoMunicipio: (
      tag(bloco(end, "endNac"), "cMun") || tag(end, "cMun")
    ).slice(0, 7),
    codigoPais: "",
    endereco: tag(end, "xLgr").slice(0, 60),
    numero: tag(end, "nro").slice(0, 10),
    bairro: tag(end, "xBairro").slice(0, 60),
  };
};

const aliquotaDe = (t: string) => {
  if (!t) return 0;
  if (!/^\d{1,3}(\.\d{1,4})?$/.test(t)) throw new Error("Alíquota inválida");
  const n = Math.round(Number(t) * 100);
  if (n > 10000) throw new Error("Alíquota inválida");
  return n;
};

/**
 * Reads an NFS-e of the national layout. null when the file is not one (the
 * caller tries NF-e next); throws a message in Portuguese when unusable.
 */
export function lerNfse(xml: string): LeituraNfse | null {
  const ped = bloco(xml, "infPedReg");
  if (ped) {
    const chave = tag(ped, "chNFSe");
    if (!chave) return null;
    // Only the registered event (evento/infEvento from the Sefin), not the
    // bare request a system sends before it is accepted.
    if (!primeiro(xml, "infEvento")) {
      throw new Error("Cancelamento sem registro da Sefin Nacional");
    }
    if (!CANCELA.some((c) => primeiro(ped, `e${c}`))) {
      throw new Error("Evento não é cancelamento de NFS-e");
    }
    if (!CHAVE_NFSE.test(chave)) throw new Error("Chave de acesso inválida");
    return { tipo: "cancelamento", chave };
  }

  const inf = primeiro(xml, "infNFSe");
  if (!inf) return null;
  const chave = /\sId="NFS([0-9A-Z]{50})"/.exec(inf.attrs)?.[1];
  if (!chave) throw new Error("Chave de acesso inválida");
  const dpsBloco = primeiro(inf.corpo, "DPS");
  const dps = bloco(dpsBloco?.corpo ?? "", "infDPS");
  if (!dps) throw new Error("NFS-e sem DPS");
  // The NFS-e level (outside the DPS) has its own <valores>: computed ones.
  const fora = dpsBloco ? inf.corpo.replace(dpsBloco.corpo, "") : inf.corpo;
  if (!GERADA.includes(tag(fora, "cStat"))) {
    throw new Error("NFS-e sem autorização da Sefin Nacional");
  }
  const competencia = /^\d{4}-\d{2}-\d{2}$/.exec(
    tag(dps, "dCompet") || tag(dps, "dhEmi").slice(0, 10),
  )?.[0];
  if (!competencia) throw new Error("Data de competência inválida");
  const emissao =
    /^\d{4}-\d{2}-\d{2}/.exec(tag(dps, "dhEmi"))?.[0] ?? competencia;

  const prest = bloco(dps, "prest");
  if (!documento(prest)) throw new Error("NFS-e sem prestador");
  const toma = bloco(dps, "toma");
  const serv = bloco(dps, "serv");
  const vDps = bloco(dps, "valores");
  const vNfse = bloco(fora, "valores");
  const mun = bloco(vDps, "tribMun");
  const fed = bloco(vDps, "tribFed");
  const pc = bloco(fed, "piscofins");
  const retPc = tag(pc, "tpRetPisCofins") === "1";
  const retencao =
    RETENCAO[tag(mun, "tpRetISSQN") as keyof typeof RETENCAO] ?? "nao";
  const iss = valor(vNfse, "vISSQN");
  const substituida = tag(bloco(dps, "subst"), "chSubstda") || null;
  if (substituida && !CHAVE_NFSE.test(substituida)) {
    throw new Error("Chave da NFS-e substituída inválida");
  }
  // No cLocIncid: the ISS falls where the service is rendered (LC 116/03
  // art. 3 caput); an ISS with neither cannot be assessed by município.
  const loc = bloco(serv, "locPrest");
  const municipio = tag(fora, "cLocIncid") || tag(loc, "cLocPrestacao");
  if (municipio && !/^\d{7}$/.test(municipio)) {
    throw new Error("Município de incidência inválido");
  }
  if (iss > 0 && !municipio) {
    throw new Error("NFS-e com ISS sem município de incidência");
  }

  return {
    tipo: "nfse",
    nfse: {
      chave,
      numero: tag(fora, "nNFSe"),
      serie: tag(dps, "serie"),
      competencia,
      emissao,
      prestador: {
        documento: documento(prest),
        // The NFS-e emit is the prestador; the DPS often leaves the name out.
        nome: tag(prest, "xNome") || tag(bloco(fora, "emit"), "xNome"),
        // The DPS of an own NFS-e may leave the address to the emit group.
        cadastro: cadastro(bloco(prest, "end") ? prest : bloco(fora, "emit")),
      },
      tomador: {
        documento: documento(toma),
        nome: tag(toma, "xNome"),
        cadastro: cadastro(toma),
      },
      codigo: tag(bloco(serv, "cServ"), "cTribNac"),
      descricao: tag(bloco(serv, "cServ"), "xDescServ").slice(0, 200),
      municipio,
      municipioNome: (
        tag(fora, "xLocIncid") || tag(fora, "xLocPrestacao")
      ).slice(0, 100),
      valor: valor(bloco(vDps, "vServPrest"), "vServ"),
      desconto: valor(bloco(vDps, "vDescCondIncond"), "vDescIncond"),
      base: valor(vNfse, "vBC"),
      aliquota: aliquotaDe(tag(vNfse, "pAliqAplic") || tag(mun, "pAliq")),
      iss,
      retencao,
      irrf: valor(fed, "vRetIRRF"),
      csll: valor(fed, "vRetCSLL"),
      inss: valor(fed, "vRetCP"),
      pis: retPc ? valor(pc, "vPis") : 0,
      cofins: retPc ? valor(pc, "vCofins") : 0,
      substituida,
    },
  };
}

/** prestador = serviço prestado (saida); tomador = serviço tomado (entrada). */
export function ladoNfse(nfse: Nfse, cnpj: string) {
  if (nfse.prestador.documento === cnpj) return "saida";
  if (nfse.tomador.documento === cnpj) return "entrada";
  return null;
}
