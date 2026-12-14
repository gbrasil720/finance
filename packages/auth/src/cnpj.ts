export const regimesTributarios = [
  "mei",
  "simples",
  "presumido",
  "real",
] as const;
export type RegimeTributario = (typeof regimesTributarios)[number];

/**
 * CPF or CNPJ without mask, uppercase. Keeps letters: since jul/2026 the CNPJ
 * may have A–Z in its first 12 positions (IN RFB 2.229/2024).
 */
export function normalizeCnpj(value: string) {
  return value.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

/**
 * Validates the two check digits of a CNPJ, numeric or alphanumeric: each
 * character is worth its ASCII code minus 48 ("A" = 17), then module 11 as
 * before (IN RFB 2.229/2024, Anexo XV). The check digits stay numeric.
 */
export function isValidCnpj(value: string) {
  const cnpj = normalizeCnpj(value);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || /^(.)\1+$/.test(cnpj)) return false;

  const weights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const digit = (len: number) => {
    const w = weights.slice(13 - len);
    let sum = 0;
    for (let i = 0; i < len; i++) sum += (cnpj.charCodeAt(i) - 48) * w[i]!;
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };

  return digit(12) === Number(cnpj[12]) && digit(13) === Number(cnpj[13]);
}

/** Validates the two check digits of a CPF (numbers only). */
export function isValidCpf(value: string) {
  const cpf = normalizeCnpj(value);
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1+$/.test(cpf)) return false;
  const digit = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

/**
 * IBGE município code: 7 digits, the last a module 10 check digit over the
 * first 6 with weights 1,2,1,2,1,2 (products above 9 add their digits), the
 * rule the NF-e uses (MOC, regra de validação do cMun). A few codes the IBGE
 * created without a valid DV are accepted as they are.
 */
export function isValidMunicipioIbge(value: string) {
  if (!/^\d{7}$/.test(value)) return false;
  if (municipiosSemDv.has(value)) return true;
  let soma = 0;
  for (let i = 0; i < 6; i++) {
    const p = Number(value[i]) * (i % 2 ? 2 : 1);
    soma += p > 9 ? p - 9 : p;
  }
  return (10 - (soma % 10)) % 10 === Number(value[6]);
}
// ponytail: the NF-e validators' list of codes whose DV does not follow the
// rule; a new one from the IBGE would be refused until added here.
const municipiosSemDv = new Set([
  "2201919", // Bom Princípio do Piauí
  "2201988", // Brejo do Piauí
  "2202251", // Canavieira
  "2611533", // Quixaba
  "3117836", // Cônego Marinho
  "3152131", // Ponto Chique
  "4305871", // Coronel Barros
  "5203939", // Buriti de Goiás
  "5203962", // Buritinópolis
]);

/** CPF (pessoa física) or CNPJ (pessoa jurídica). */
export function isValidDocumento(value: string) {
  return isValidCpf(value) || isValidCnpj(value);
}

export const ufs =
  "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(
    " ",
  );

/** Company fields the SPED files need, with their rules (client-safe). */
const camposFiscais = {
  uf: (v: string) => (ufs.includes(v.toUpperCase()) ? v.toUpperCase() : null),
  inscricaoEstadual: (v: string) => {
    const s = v.toUpperCase().replace(/[.\-/\s]/g, "");
    return /^(\d{2,14}|ISENTO)$/.test(s) ? s : null;
  },
  codigoMunicipio: (v: string) =>
    isValidMunicipioIbge(v.trim()) ? v.trim() : null,
  cep: (v: string) => {
    const s = v.replace(/\D/g, "");
    return s.length === 8 ? s : null;
  },
  endereco: (v: string) => texto(v, 60),
  numero: (v: string) => texto(v, 10),
  bairro: (v: string) => texto(v, 60),
  contadorNome: (v: string) => texto(v, 100),
  contadorCpf: (v: string) => (isValidCpf(v) ? normalizeCnpj(v) : null),
  contadorCrc: (v: string) => {
    const s = v.toUpperCase().replace(/[\s/]/g, "");
    return /^[A-Z0-9.-]{3,15}$/.test(s) ? s : null;
  },
  contadorEmail: (v: string) =>
    /^[^\s@|]{1,64}@[^\s@|]{1,190}\.[^\s@|]{2,}$/.test(v.trim())
      ? v.trim()
      : null,
  contadorCodigoMunicipio: (v: string) =>
    isValidMunicipioIbge(v.trim()) ? v.trim() : null,
  // COD_CTA: up to 255 characters, no separator.
  contaContabilReceita: (v: string) => texto(v, 60),
  contaContabilCompras: (v: string) => texto(v, 60),
};
const texto = (v: string, max: number) => {
  const s = v.replace(/[|\p{Cc}]/gu, " ").trim();
  return s && s.length <= max ? s : null;
};
export type CampoFiscal = keyof typeof camposFiscais;
export const nomesCampoFiscal: Record<CampoFiscal, string> = {
  uf: "UF",
  inscricaoEstadual: "Inscrição estadual",
  codigoMunicipio: "Código do município (IBGE)",
  cep: "CEP",
  endereco: "Endereço",
  numero: "Número",
  bairro: "Bairro",
  contadorNome: "Nome do contador",
  contadorCpf: "CPF do contador",
  contadorCrc: "CRC do contador",
  contadorEmail: "E-mail do contador",
  contadorCodigoMunicipio: "Município do contador (IBGE)",
  contaContabilReceita: "Conta contábil de receitas",
  contaContabilCompras: "Conta contábil de compras",
};

/**
 * Normalizes the fiscal fields present in `data`: "" or null clears one.
 * Returns the invalid field's name instead when a value breaks its rule.
 */
export function normalizarCadastroFiscal(data: Record<string, unknown>) {
  const out: Partial<Record<CampoFiscal, string | null>> = {};
  for (const [k, regra] of Object.entries(camposFiscais)) {
    const v = data[k];
    if (v === undefined) continue;
    if (v === null || v === "") {
      out[k as CampoFiscal] = null;
      continue;
    }
    const n = typeof v === "string" ? regra(v) : null;
    if (n === null) return { invalido: k as CampoFiscal };
    out[k as CampoFiscal] = n;
  }
  return { valores: out };
}
