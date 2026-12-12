export const regimesTributarios = [
  "mei",
  "simples",
  "presumido",
  "real",
] as const;
export type RegimeTributario = (typeof regimesTributarios)[number];

export function normalizeCnpj(value: string) {
  return value.replace(/\D/g, "");
}

/** Validates the two check digits of a numeric CNPJ. */
export function isValidCnpj(value: string) {
  const cnpj = normalizeCnpj(value);
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false;

  const weights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const digit = (len: number) => {
    const w = weights.slice(13 - len);
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cnpj[i]) * w[i]!;
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };

  return digit(12) === Number(cnpj[12]) && digit(13) === Number(cnpj[13]);
}
