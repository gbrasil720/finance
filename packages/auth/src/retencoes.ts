// Client-safe withholding rules (retenções na fonte) for services.
// Rates are in hundredths of a percent: 150 = 1,50%.

import { darfsIrrf } from "./natureza-rendimento";

export const tributosRetencao = ["irrf", "csrf", "inss", "iss"] as const;
export type TributoRetencao = (typeof tributosRetencao)[number];

export const nomesRetencao: Record<TributoRetencao, string> = {
  irrf: "IRRF",
  csrf: "CSRF (PIS/COFINS/CSLL)",
  inss: "INSS",
  iss: "ISS",
};

/**
 * How each retention is paid. ISS goes to the city's own guide. IRRF's DARF
 * code follows the natureza do rendimento (darfIrrf): 1708 is the usual one
 * for services from a PJ.
 */
export const guiaRetencao: Record<TributoRetencao, string> = {
  irrf: "DARF 1708",
  csrf: "DARF 5952",
  inss: "DCTFWeb/GPS",
  iss: "Guia ISS municipal",
};

/** Document of a guide: the IRRF one carries its own código de receita. */
export const documentoGuia = (tributo: TributoRetencao, darf: string) =>
  tributo === "irrf" ? `DARF ${darf}` : guiaRetencao[tributo];

/** The tax a guide pays, read back from its document. */
export function tributoDaGuia(documento: string | null) {
  const t = tributosRetencao.find((t) => guiaRetencao[t] === documento);
  if (t) return t;
  const darf = /^DARF (\d{4})$/.exec(documento ?? "")?.[1];
  return darf && darfsIrrf.has(darf) ? "irrf" : null;
}

/**
 * Usual rates. IRRF 1,5% on professional services (RIR/2018, art. 714; 1% on
 * cleaning, security and the like, art. 716); CSRF 4,65% (Lei 10.833/2003,
 * art. 30); INSS 11% on labour hire (Lei 8.212/1991, art. 31). ISS has no
 * default: the city's rate is informed (LC 116/2003: 2% to 5%).
 */
export const aliquotaPadrao: Partial<Record<TributoRetencao, number>> = {
  irrf: 150,
  csrf: 465,
  inss: 1100,
};

/** CSRF of R$ 10,00 or less is not withheld (Lei 10.833/2003, art. 31, §3º). */
export const DISPENSA_CSRF = 1000;

/**
 * Smallest amount a guide may carry (Lei 9.430/1996, art. 68). INSS below it
 * is not withheld: IN RFB 2.110/2022, the waiver that was art. 120, I, of
 * IN RFB 971/2009. IRRF below it is still withheld, but its DARF is not paid
 * alone: it is added to the next DARF of the same code (art. 68, §1º).
 * ponytail: the article number in IN 2.110 is for the accountant to confirm;
 * IRRF under R$ 10 gets a warning, not an automatic merge into next month's
 * guide.
 */
export const MINIMO_GUIA = 1000;

export type RetencaoInput = {
  tributo: TributoRetencao;
  aliquota: number;
  base?: number; // centavos; defaults to the gross amount
};

export type Retencao = Required<RetencaoInput> & {
  valor: number; // centavos withheld; 0 when waived
  dispensada: boolean;
  // IRRF under R$ 10: withheld, but paid with the next DARF of its code.
  acumular: boolean;
};

/**
 * IRRF on income paid to a pessoa física: the monthly progressive table
 * (Lei 11.482/2007, art. 1º, XII, from Lei 15.191/2025, since 05/2025), less
 * the reduction of Lei 9.250/1995, art. 3º-A (Lei 15.270/2025, since
 * 01/2026): none due up to R$ 5.000,00, then R$ 978,62 − 0,133145 × income
 * up to R$ 7.350,00. Base and result in centavos.
 * ponytail: each payment on its own, with no deductions (dependentes, INSS,
 * desconto simplificado de R$ 607,20) and not added to the person's other
 * income of the month; the accountant adjusts when those apply.
 */
const faixasIrpf = [
  // [up to, rate in hundredths of a percent, amount to deduct]
  [242880, 0, 0],
  [282665, 750, 18216],
  [375105, 1500, 39416],
  [466468, 2250, 67549],
  [Number.POSITIVE_INFINITY, 2750, 90873],
] as const;

export function irrfPf(base: number) {
  const [, aliq, deduzir] = faixasIrpf.find(([ate]) => base <= ate) ?? [
    0, 0, 0,
  ];
  const imposto = Math.max(0, valorRetido(base, aliq) - deduzir);
  const reducao =
    base <= 500000
      ? imposto
      : base <= 735000
        ? Math.max(0, 97862 - Math.round(0.133145 * base))
        : 0;
  return imposto - Math.min(imposto, reducao);
}

/** base × rate, rounded half up to the centavo, in integers only. */
export function valorRetido(base: number, aliquota: number) {
  return Math.floor((base * aliquota + 5000) / 10000);
}

/**
 * Withholdings on a gross amount and what is left to pay the supplier.
 * To a pessoa física (`pf`), IRRF follows the progressive table (irrfPf);
 * the rate stays only as informed.
 * Throws on a repeated tax, a base above the gross amount or nothing left.
 * CSRF up to R$ 10 and INSS under R$ 10 are waived; IRRF is always withheld
 * (the payer answers for what it fails to withhold).
 */
export function calcularRetencoes(
  bruto: number,
  itens: RetencaoInput[],
  // Paid to a pessoa física: IRRF by the progressive table, not the rate.
  { pf = false }: { pf?: boolean } = {},
) {
  const vistos = new Set<TributoRetencao>();
  const retencoes: Retencao[] = itens.map((i) => {
    if (vistos.has(i.tributo))
      throw new Error(`${nomesRetencao[i.tributo]} informado duas vezes`);
    vistos.add(i.tributo);
    const base = i.base ?? bruto;
    if (base > bruto)
      throw new Error(
        `Base de ${nomesRetencao[i.tributo]} maior que o valor bruto`,
      );
    const calculado =
      pf && i.tributo === "irrf" ? irrfPf(base) : valorRetido(base, i.aliquota);
    const dispensada =
      (i.tributo === "csrf" && calculado <= DISPENSA_CSRF) ||
      (i.tributo === "inss" && calculado < MINIMO_GUIA);
    const valor = dispensada ? 0 : calculado;
    return {
      tributo: i.tributo,
      aliquota: i.aliquota,
      base,
      valor,
      dispensada,
      acumular: precisaAcumular(i.tributo, valor),
    };
  });
  const total = retencoes.reduce((s, r) => s + r.valor, 0);
  if (total >= bruto) throw new Error("Retenções consomem todo o valor bruto");
  return { bruto, retencoes, total, liquido: bruto - total };
}

/** IRRF withheld under R$ 10: no DARF of its own (Lei 9.430/1996, art. 68). */
export const precisaAcumular = (tributo: TributoRetencao, valor: number) =>
  tributo === "irrf" && valor > 0 && valor < MINIMO_GUIA;

/**
 * Legal due date of a withholding. IRRF and CSRF count from the payment: by
 * the 20th of the next month (Lei 11.196/2005, art. 70, I, d; Lei
 * 10.833/2003, art. 35). INSS counts from the invoice: the 20th of the next
 * month (Lei 8.212/1991, art. 31). Weekends move it to the Friday before.
 * ponytail: ISS counts from the invoice and is due on the 10th (São Paulo and
 * most capitals); each city sets its own, and bank holidays are not checked.
 */
export const contaDoPagamento = (t: TributoRetencao) =>
  t === "irrf" || t === "csrf";

export function vencimentoRetencao(tributo: TributoRetencao, data: string) {
  const [a = 0, m = 0] = data.split("-").map(Number);
  const d = new Date(Date.UTC(a, m, tributo === "iss" ? 10 : 20));
  const semana = d.getUTCDay();
  if (semana === 0) d.setUTCDate(d.getUTCDate() - 2);
  if (semana === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
