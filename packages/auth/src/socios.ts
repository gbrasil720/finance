// Client-safe: the partner (QSA) checks, shared by the server and the web app.
import { isValidCpf, normalizeCnpj } from "./cnpj";

/** "  Ána  MARTINS " → "ana martins": accents, case and spaces aside. */
export const normalizarNome = (nome: string) =>
  nome
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * The Receita shows a partner's CPF as ***123456**: digits 4 to 9. A CPF
 * matches when it is valid and has those six digits there. It says the
 * number is compatible, not who typed it.
 */
export function cpfConfere(mascara: string | null, cpf: string) {
  const publicos = mascara?.match(/^\*{3}(\d{6})\*{2}$/)?.[1];
  const digitos = normalizeCnpj(cpf);
  return !!publicos && isValidCpf(digitos) && digitos.slice(3, 9) === publicos;
}

/** Name of the account and the six public digits, both against the QSA. */
export const socioConfere = (
  socio: { nome: string; cpf: string | null },
  nomeConta: string,
  cpf: string,
) =>
  normalizarNome(socio.nome) === normalizarNome(nomeConta) &&
  cpfConfere(socio.cpf, cpf);

/** Administrador and Sócio-Administrador suggest admin; anyone else, leitor. */
export const perfilSugerido = (qualificacao: string | null) =>
  /administrador/i.test(qualificacao ?? "")
    ? ("admin" as const)
    : ("leitor" as const);
