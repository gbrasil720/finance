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

/** Validates the two check digits of a CPF. */
export function isValidCpf(value: string) {
  const cpf = normalizeCnpj(value);
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  const digit = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

/** CPF (pessoa física) or CNPJ (pessoa jurídica). */
export function isValidDocumento(value: string) {
  return isValidCpf(value) || isValidCnpj(value);
}
