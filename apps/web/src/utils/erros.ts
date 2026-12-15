// What a failed request means to the person: no internet, the server down,
// a service outside down, or a bug (with the server's reference code).
// Pure, so the retry policy and the messages are tested without a browser.

/** An answer that is not ours (a gateway's HTML page): only the status counts. */
export class ErroHttp extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

type Talvez = { status?: unknown; code?: unknown; message?: unknown };
const statusDe = (e: unknown) => {
  const s = (e as Talvez | null)?.status;
  return typeof s === "number" ? s : 0;
};

/** fetch() never got an answer: offline, DNS, the server down, a dropped link. */
export const semResposta = (e: unknown) =>
  e instanceof TypeError && /fetch|network|load failed|conex/i.test(e.message);

/** The session ended: sign in again. */
export const sessaoExpirada = (e: unknown) =>
  (e as Talvez | null)?.code === "UNAUTHORIZED" || statusDe(e) === 401;

/** Worth asking again: no answer, or the server failed (never a 4xx). */
export const transitorio = (e: unknown) => semResposta(e) || statusDe(e) >= 500;

/** Queries try twice more on a transient failure (1 s, then 2 s apart). */
export const repetirConsulta = (falhas: number, e: unknown) =>
  falhas < 2 && transitorio(e);

export const OFFLINE =
  "Sem internet. Confira sua conexão: os dados voltam a carregar sozinhos.";
export const FORA_DO_AR =
  "Não conseguimos falar com o servidor. Tente de novo em instantes.";
export const INDISPONIVEL =
  "O servidor está indisponível no momento. Tente de novo em instantes.";
export const INESPERADO =
  "Algo deu errado do nosso lado. Tente de novo; se continuar, fale com o suporte.";

/**
 * The message for a failure that is not the person's doing, or undefined
 * for any other (left to friendlyError's own rules). Our server's 5xx
 * messages ("O Bling não respondeu…", "…código 1A2B3C4D") are kept.
 */
export function mensagemTransitoria(
  e: unknown,
  online = typeof navigator === "undefined" || navigator.onLine,
) {
  if (semResposta(e)) return online ? FORA_DO_AR : OFFLINE;
  const status = statusDe(e);
  if (status < 500) return undefined;
  const m = (e as Talvez).message;
  // Our messages are Portuguese; oRPC's and gateways' defaults are not.
  const nossa = typeof m === "string" && /[ãçéêíóõú]/i.test(m) ? m : "";
  if (status === 500) return nossa || INESPERADO;
  return nossa || INDISPONIVEL;
}
