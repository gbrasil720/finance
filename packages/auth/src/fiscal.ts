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

/** Sums of the month's valid notes, by side, in centavos. */
export type TotaisMes = {
  mes: string; // YYYY-MM
  saida: { produtos: number; icms: number; ipi: number };
  entrada: { produtos: number; icms: number; ipi: number };
};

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
 * regime's rate to the products value. Simples and MEI pay through the DAS,
 * so they get no lines (null).
 * ponytail: every purchase is taken as creditable (no CFOP/CST filter) and
 * returns are not netted; refine when an accountant reviews real books.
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
    const base = {
      icms: [m.saida.icms, m.entrada.icms],
      ipi: [m.saida.ipi, m.entrada.ipi],
      pis: [
        Math.round(m.saida.produtos * aliq.pis),
        regime === "real" ? Math.round(m.entrada.produtos * aliq.pis) : 0,
      ],
      cofins: [
        Math.round(m.saida.produtos * aliq.cofins),
        regime === "real" ? Math.round(m.entrada.produtos * aliq.cofins) : 0,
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

const vazio = (mes: string): TotaisMes => ({
  mes,
  saida: { produtos: 0, icms: 0, ipi: 0 },
  entrada: { produtos: 0, icms: 0, ipi: 0 },
});

/** Usual due date: day 25 of the next month (DARF); ICMS varies by state. */
export function vencimentoPadrao(mes: string, tributo: Tributo) {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m, tributo === "icms" ? 20 : 25));
  return d.toISOString().slice(0, 10);
}
