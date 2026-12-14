// Client-safe monthly tax calculation from imported NF-e totals.

import type { RegimeTributario } from "./cnpj";

export const tributos = ["icms", "ipi", "pis", "cofins"] as const;
export type Tributo = (typeof tributos)[number];
export const nomesTributo: Record<Tributo, string> = {
  icms: "ICMS",
  ipi: "IPI",
  pis: "PIS",
  cofins: "COFINS",
};

/**
 * Sums of the month's valid notes, by side, in centavos, already split by
 * CFOP (see classeCfop): only creditable purchases and returns carry credits.
 */
export type TotaisMes = {
  mes: string; // YYYY-MM
  saida: {
    icms: number; // every ICMS on issued notes is a debit
    ipi: number;
    receita: number; // products value of sales (PIS/COFINS base)
    devolucao: number; // returns of purchases: reduce purchase credits
    ibs: number; // destacado on every issued note (LC 214/2025)
    cbs: number;
    pisRetido: number; // withheld by the tomador on services rendered
    cofinsRetido: number;
  };
  entrada: {
    icms: number; // creditable: purchases for resale/production and returns
    ipi: number;
    base: number; // products value of creditable purchases
    devolucao: number; // returns of sales: reduce the revenue base
    ibs: number; // on every received note: broad credit (LC 214, art. 47)
    cbs: number;
  };
};

// CFOP operation (last 3 digits). The XML carries the issuer's CFOP; for a
// purchase it is the supplier's sale (x102), which maps to our x102 purchase.
const DEVOLUCAO_ENTRADA = new Set(
  "201 202 203 204 208 209 410 411 503 504 553 660 661 662".split(" "),
);
const DEVOLUCAO_SAIDA = new Set(
  "201 202 208 209 210 410 411 412 413 503 504 553 555 556 660 661 662".split(
    " ",
  ),
);
// x351–x360: transport services (CT-e). Freight the company takes (tomador)
// is a cost with ICMS credit (LC 87/96, art. 20); issued, it is revenue.
// ponytail: freight on use/consumption goods is credited too; split by the
// CT-e's NF-e keys if the accountant asks.
const TRANSPORTE = "351 352 353 354 355 356 357 358 359 360";
const CREDITO = new Set(
  `101 102 103 104 105 106 111 113 116 117 118 120 121 122 124 125 126 401 403 651 652 653 658 659 ${TRANSPORTE}`.split(
    " ",
  ),
);
const RECEITA_EXTRA = new Set(
  `651 652 653 654 655 656 667 932 933 ${TRANSPORTE}`.split(" "),
);

export const classesItem = {
  entrada: ["credito", "devolucao", "outro"],
  saida: ["receita", "devolucao", "outro"],
} as const;
export type ClasseItem = (typeof classesItem)[keyof typeof classesItem][number];

/**
 * What an item means for the taxes of the company, by default.
 * A purchase is taken at the supplier's CFOP (a sale for resale is credited
 * even if the company uses it itself); the accountant can override it per
 * item (documento_item.classe, see fiscal.reclassificar).
 */
export function classeCfop(
  cfop: string,
  lado: "entrada" | "saida",
): ClasseItem {
  const op = cfop.slice(1);
  if (lado === "entrada") {
    if (DEVOLUCAO_ENTRADA.has(op)) return "devolucao";
    return CREDITO.has(op) ? "credito" : "outro";
  }
  if (DEVOLUCAO_SAIDA.has(op)) return "devolucao";
  const receita =
    (/^[14]\d\d$/.test(op) && Number(op.slice(1)) <= 25) ||
    RECEITA_EXTRA.has(op);
  return receita ? "receita" : "outro";
}

/** Folds item sums (by month, side, CFOP and override) into the months' totals. */
export function totaisPorMes(
  linhas: {
    mes: string;
    lado: "entrada" | "saida";
    cfop: string;
    valor: number;
    icms: number;
    ipi: number;
    classe?: ClasseItem | null; // override; null = by CFOP
    ibs?: number;
    cbs?: number;
    pisRetido?: number; // NFS-e prestadas: withheld by the tomador
    cofinsRetido?: number;
  }[],
) {
  const meses = new Map<string, TotaisMes>();
  for (const l of linhas) {
    const m = meses.get(l.mes) ?? totaisVazios(l.mes);
    const classe = l.classe ?? classeCfop(l.cfop, l.lado);
    // Returns carry their own destaque, so plain sums net out by themselves.
    m[l.lado].ibs += l.ibs ?? 0;
    m[l.lado].cbs += l.cbs ?? 0;
    if (l.lado === "saida") {
      m.saida.pisRetido += l.pisRetido ?? 0;
      m.saida.cofinsRetido += l.cofinsRetido ?? 0;
      m.saida.icms += l.icms;
      m.saida.ipi += l.ipi;
      if (classe === "receita") m.saida.receita += l.valor;
      if (classe === "devolucao") m.saida.devolucao += l.valor;
    } else if (classe !== "outro") {
      m.entrada.icms += l.icms;
      m.entrada.ipi += l.ipi;
      if (classe === "credito") m.entrada.base += l.valor;
      else m.entrada.devolucao += l.valor;
    }
    meses.set(l.mes, m);
  }
  return [...meses.values()];
}

export type LinhaApuracao = {
  tributo: Tributo;
  debito: number;
  credito: number;
  saldoAnterior: number; // credit carried from earlier months
  retido: number; // withheld at source by tomadores (PIS/COFINS only)
  aRecolher: number;
  saldoCredor: number; // credit carried to the next month
};

// PIS/COFINS: cumulative (Presumido) and non-cumulative (Real) rates.
const ALIQUOTAS = {
  presumido: { pis: 0.0065, cofins: 0.03 },
  real: { pis: 0.0165, cofins: 0.076 },
};

/**
 * Debits on sales minus credits on purchases, with credit balances carried
 * month to month. ICMS/IPI use the amounts on the notes; PIS/COFINS apply the
 * regime's rate to sales net of returns (and, in the Real, to creditable
 * purchases net of returns). PIS/COFINS withheld by tomadores on services
 * rendered are an advance of the month's tax (Lei 10.833/03 art. 30 and 36):
 * they reduce what is due, and any excess carries like a credit. Simples and
 * MEI pay through the DAS, so they get no lines (null).
 */
export function apurar(
  regime: RegimeTributario,
  meses: TotaisMes[],
  mes: string,
): LinhaApuracao[] | null {
  if (regime !== "presumido" && regime !== "real") return null;
  const aliq = ALIQUOTAS[regime];
  const saldo: Record<Tributo, number> = { icms: 0, ipi: 0, pis: 0, cofins: 0 };
  let linhas: LinhaApuracao[] = [];
  const ordem = [...meses]
    .filter((m) => m.mes <= mes)
    .sort((a, b) => a.mes.localeCompare(b.mes));
  if (ordem.at(-1)?.mes !== mes) ordem.push(totaisVazios(mes));
  for (const m of ordem) {
    const receita = Math.max(0, m.saida.receita - m.entrada.devolucao);
    // Returns beyond the month's purchases reverse credits taken before.
    const creditavel = m.entrada.base - m.saida.devolucao;
    const estorno = regime === "real" ? Math.max(0, -creditavel) : 0;
    const credito = regime === "real" ? Math.max(0, creditavel) : 0;
    const base = {
      icms: [m.saida.icms, m.entrada.icms],
      ipi: [m.saida.ipi, m.entrada.ipi],
      pis: [
        Math.round((receita + estorno) * aliq.pis),
        Math.round(credito * aliq.pis),
      ],
      cofins: [
        Math.round((receita + estorno) * aliq.cofins),
        Math.round(credito * aliq.cofins),
      ],
    } as Record<Tributo, [number, number]>;
    const retidos: Record<Tributo, number> = {
      icms: 0,
      ipi: 0,
      pis: m.saida.pisRetido,
      cofins: m.saida.cofinsRetido,
    };
    linhas = tributos.map((t) => {
      const [debito, credito] = base[t];
      const saldoAnterior = saldo[t];
      const retido = retidos[t];
      const resto = debito - credito - saldoAnterior - retido;
      saldo[t] = Math.max(0, -resto);
      return {
        tributo: t,
        debito,
        credito,
        saldoAnterior,
        retido,
        aRecolher: Math.max(0, resto),
        saldoCredor: saldo[t],
      };
    });
  }
  return linhas;
}

/** A month without any document. */
export function totaisVazios(mes: string): TotaisMes {
  return {
    mes,
    saida: {
      icms: 0,
      ipi: 0,
      receita: 0,
      devolucao: 0,
      ibs: 0,
      cbs: 0,
      pisRetido: 0,
      cofinsRetido: 0,
    },
    entrada: { icms: 0, ipi: 0, base: 0, devolucao: 0, ibs: 0, cbs: 0 },
  };
}

export type LinhaReforma = Omit<LinhaApuracao, "tributo" | "retido"> & {
  tributo: "cbs" | "ibs";
  nome: string;
  aliquota: number | null; // test rate (percent) in 2026; null afterwards
};

/**
 * CBS and IBS (LC 214/2025) from the amounts on the notes: debit on issued
 * notes, credit on received ones (art. 47, broad credit). 2026 is the test
 * year (arts. 343 to 348: CBS 0.9%, IBS 0.1%, compensable with PIS/COFINS,
 * no payment when the accessory obligations are met): the lines are
 * informative and no guide is launched. From 2027 the same debit minus
 * credit is due, with the credit balance carried; 2026 balances do not carry.
 * ponytail: from 2027 payment goes mostly through split payment and the
 * Comitê Gestor's assessment; launch guides once the rules are out.
 */
export function apurarReforma(
  meses: TotaisMes[],
  mes: string,
): { informativo: boolean; linhas: LinhaReforma[] } {
  const saldo = { cbs: 0, ibs: 0 };
  let linhas: LinhaReforma[] = [];
  const ordem = [...meses]
    .filter((m) => m.mes <= mes)
    .sort((a, b) => a.mes.localeCompare(b.mes));
  if (ordem.at(-1)?.mes !== mes) ordem.push(totaisVazios(mes));
  const teste = (m: string) => m < "2027-01";
  for (const m of ordem) {
    linhas = (["cbs", "ibs"] as const).map((t) => {
      const debito = m.saida[t];
      const credito = m.entrada[t];
      const saldoAnterior = saldo[t];
      const resto = debito - credito - saldoAnterior;
      const saldoCredor = Math.max(0, -resto);
      saldo[t] = teste(m.mes) ? 0 : saldoCredor;
      return {
        tributo: t,
        nome: t.toUpperCase(),
        aliquota: teste(m.mes) ? { cbs: 0.9, ibs: 0.1 }[t] : null,
        debito,
        credito,
        saldoAnterior,
        aRecolher: Math.max(0, resto),
        saldoCredor,
      };
    });
  }
  return { informativo: teste(mes), linhas };
}

/**
 * Usual due date in the next month: day 25 (DARF); ICMS varies by state.
 * ponytail: ISS on day 10, but each município sets its own date; the guide
 * takes another date when launched.
 */
export function vencimentoPadrao(mes: string, tributo: Tributo | TributoIss) {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  const dia = tributo === "icms" ? 20 : tributo.startsWith("iss") ? 10 : 25;
  return new Date(Date.UTC(a, m, dia)).toISOString().slice(0, 10);
}

// ISS, by município of incidence (LC 116/03 art. 3): the company's own ISS on
// services rendered, and the ISS it withheld as tomador (substituto, art. 6).
export const tributosIss = ["iss", "iss_retido"] as const;
export type TributoIss = (typeof tributosIss)[number];
export const nomesIss: Record<TributoIss, string> = {
  iss: "ISS",
  iss_retido: "ISS retido",
};

export type LinhaIss = {
  tributo: TributoIss;
  municipio: string; // IBGE code
  municipioNome: string;
  base: number;
  aRecolher: number;
};

/**
 * The month's ISS lines from the valid NFS-e sums (by side, withholding and
 * município). Own ISS: services rendered not withheld by the tomador; in the
 * Simples/MEI it is paid in the DAS (LC 123/06 art. 13 VIII), so it has no
 * line there. Withheld: services taken where the company is the one that
 * withholds, which any regime pays as substituto.
 */
export function apurarIss(
  regime: RegimeTributario,
  somas: {
    lado: "entrada" | "saida";
    retencao: string;
    municipio: string;
    municipioNome: string;
    base: number;
    iss: number;
  }[],
): LinhaIss[] {
  const proprio = regime === "presumido" || regime === "real";
  const linhas = new Map<string, LinhaIss>();
  for (const s of somas) {
    const tributo =
      s.lado === "saida" && s.retencao === "nao" && proprio
        ? "iss"
        : s.lado === "entrada" && s.retencao === "tomador"
          ? "iss_retido"
          : null;
    if (!tributo || s.iss <= 0) continue;
    const k = `${tributo}:${s.municipio}`;
    const l = linhas.get(k) ?? {
      tributo,
      municipio: s.municipio,
      municipioNome: s.municipioNome,
      base: 0,
      aRecolher: 0,
    };
    l.base += s.base;
    l.aRecolher += s.iss;
    linhas.set(k, l);
  }
  return [...linhas.values()].sort(
    (a, b) =>
      a.municipioNome.localeCompare(b.municipioNome) ||
      a.tributo.localeCompare(b.tributo),
  );
}
