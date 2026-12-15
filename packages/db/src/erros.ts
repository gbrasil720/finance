// Failures that say nothing about the request itself: the same call may work
// a moment later. Postgres SQLSTATEs and Node socket codes, looked for along
// the cause chain (drizzle wraps the driver error in its own).

/** Postgres rolled the transaction back: nothing of it was kept. */
const desfeita = new Set(["40001", "40P01"]);

/**
 * Connection gone or refused (class 08), server shutting down or restarting
 * (57P01-57P03), too many connections (53300), plus rollbacks above.
 */
const pg = /^(08...|57P0[123]|53300|40001|40P01)$/;

const rede = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
]);

// pg and Hyperdrive state these in the message, without a code.
const mensagens =
  /Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error|Connection ended unexpectedly|socket hang up|fetch failed|Tempo esgotado/i;

function cadeia(e: unknown) {
  const erros: { code?: unknown; name?: unknown; message?: unknown }[] = [];
  for (let x = e, n = 0; x && typeof x === "object" && n < 5; n++) {
    erros.push(x as never);
    x = (x as { cause?: unknown }).cause;
  }
  return erros;
}

/** The SQLSTATE of a database error, if any along the cause chain. */
export function codigoPg(e: unknown) {
  return cadeia(e)
    .map((x) => x.code)
    .find((c): c is string => typeof c === "string" && /^[0-9A-Z]{5}$/.test(c));
}

/** Postgres undid the whole transaction (serialization failure, deadlock). */
export const desfeitaPeloBanco = (e: unknown) =>
  desfeita.has(codigoPg(e) ?? "");

/** A network failure or timeout talking to anything (database or HTTP). */
export const falhaDeRede = (e: unknown) =>
  cadeia(e).some(
    (x) =>
      (typeof x.code === "string" && rede.has(x.code)) ||
      x.name === "TimeoutError" ||
      x.name === "AbortError" ||
      (typeof x.message === "string" && mensagens.test(x.message)),
  );

/** Worth trying again shortly: the database or the network hiccuped. */
export const transitorio = (e: unknown) =>
  !cadeia(e).some((x) => x instanceof ResultadoIncerto) &&
  (pg.test(codigoPg(e) ?? "") || falhaDeRede(e));

/**
 * The connection dropped while a write was under way (a transaction that
 * wrote, while committing; a Better Auth route, after a query answered):
 * it may or may not be in the database. Never "try again": the person
 * checks first, or the write could land twice.
 */
export class ResultadoIncerto extends Error {
  constructor(cause: unknown) {
    super("A escrita perdeu a conexão: resultado incerto", {
      cause,
    });
  }
}
