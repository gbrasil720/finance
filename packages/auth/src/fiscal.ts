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
  }[],
) {
  const meses = new Map<string, TotaisMes>();
  for (const l of linhas) {
    const m = meses.get(l.mes) ?? vazio(l.mes);
    const classe = l.classe ?? classeCfop(l.cfop, l.lado);
    // Returns carry their own destaque, so plain sums net out by themselves.
    m[l.lado].ibs += l.ibs ?? 0;
    m[l.lado].cbs += l.cbs ?? 0;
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
    saida: { icms: 0, ipi: 0, receita: 0, devolucao: 0, ibs: 0, cbs: 0 },
    entrada: { icms: 0, ipi: 0, base: 0, devolucao: 0, ibs: 0, cbs: 0 },
  };
}

export type LinhaReforma = Omit<LinhaApuracao, "tributo"> & {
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
  if (ordem.at(-1)?.mes !== mes) ordem.push(vazio(mes));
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

/** Usual due date: day 25 of the next month (DARF); ICMS varies by state. */
export function vencimentoPadrao(mes: string, tributo: Tributo) {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m, tributo === "icms" ? 20 : 25));
  return d.toISOString().slice(0, 10);
}
