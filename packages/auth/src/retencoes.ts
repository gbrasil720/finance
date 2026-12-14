// Client-safe withholding rules (retenções na fonte) for services.
// Rates are in hundredths of a percent: 150 = 1,50%.

export const tributosRetencao = ["irrf", "csrf", "inss", "iss"] as const;
export type TributoRetencao = (typeof tributosRetencao)[number];

export const nomesRetencao: Record<TributoRetencao, string> = {
  irrf: "IRRF",
  csrf: "CSRF (PIS/COFINS/CSLL)",
  inss: "INSS",
  iss: "ISS",
};

/** How each retention is paid. ISS goes to the city's own guide. */
export const guiaRetencao: Record<TributoRetencao, string> = {
  irrf: "DARF 1708",
  csrf: "DARF 5952",
  inss: "DCTFWeb/GPS",
  iss: "Guia ISS municipal",
};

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

export type RetencaoInput = {
  tributo: TributoRetencao;
  aliquota: number;
  base?: number; // centavos; defaults to the gross amount
};

export type Retencao = Required<RetencaoInput> & {
  valor: number; // centavos withheld; 0 when waived
  dispensada: boolean;
};

/** base × rate, rounded half up to the centavo, in integers only. */
export function valorRetido(base: number, aliquota: number) {
  return Math.floor((base * aliquota + 5000) / 10000);
}

/**
 * Withholdings on a gross amount and what is left to pay the supplier.
 * Throws on a repeated tax, a base above the gross amount or nothing left.
 * ponytail: only CSRF has the R$ 10 waiver; IRRF and INSS are always
 * withheld (conservative: the payer answers for what it fails to withhold).
 */
export function calcularRetencoes(bruto: number, itens: RetencaoInput[]) {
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
    const calculado = valorRetido(base, i.aliquota);
    const dispensada = i.tributo === "csrf" && calculado <= DISPENSA_CSRF;
    return {
      tributo: i.tributo,
      aliquota: i.aliquota,
      base,
      valor: dispensada ? 0 : calculado,
      dispensada,
    };
  });
  const total = retencoes.reduce((s, r) => s + r.valor, 0);
  if (total >= bruto) throw new Error("Retenções consomem todo o valor bruto");
  return { bruto, retencoes, total, liquido: bruto - total };
}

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
