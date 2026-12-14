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
  };
  entrada: {
    icms: number; // creditable: purchases for resale/production and returns
    ipi: number;
    base: number; // products value of creditable purchases
    devolucao: number; // returns of sales: reduce the revenue base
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
const CREDITO = new Set(
  "101 102 103 104 105 106 111 113 116 117 118 120 121 122 124 125 126 401 403 651 652 653 658 659".split(
    " ",
  ),
);
const RECEITA_EXTRA = new Set("651 652 653 654 655 656 667 932 933".split(" "));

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
  }[],
) {
  const meses = new Map<string, TotaisMes>();
  for (const l of linhas) {
    const m = meses.get(l.mes) ?? vazio(l.mes);
    const classe = l.classe ?? classeCfop(l.cfop, l.lado);
    if (l.lado === "saida") {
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
 * purchases net of returns). Simples and MEI pay through the DAS,
 * so they get no lines (null).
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
  if (ordem.at(-1)?.mes !== mes) ordem.push(vazio(mes));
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
    linhas = tributos.map((t) => {
      const [debito, credito] = base[t];
      const saldoAnterior = saldo[t];
      const resto = debito - credito - saldoAnterior;
      saldo[t] = Math.max(0, -resto);
      return {
        tributo: t,
        debito,
        credito,
        saldoAnterior,
        aRecolher: Math.max(0, resto),
        saldoCredor: saldo[t],
      };
    });
  }
  return linhas;
}

function vazio(mes: string): TotaisMes {
  return {
    mes,
    saida: { icms: 0, ipi: 0, receita: 0, devolucao: 0 },
    entrada: { icms: 0, ipi: 0, base: 0, devolucao: 0 },
  };
}

/** Usual due date: day 25 of the next month (DARF); ICMS varies by state. */
export function vencimentoPadrao(mes: string, tributo: Tributo) {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m, tributo === "icms" ? 20 : 25));
  return d.toISOString().slice(0, 10);
}
