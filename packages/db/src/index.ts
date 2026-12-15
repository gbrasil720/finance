import { AsyncLocalStorage } from "node:async_hooks";
import { env } from "@gestor-financeiro/env/server";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { ResultadoIncerto, transitorio } from "./erros";
import * as schema from "./schema";

/**
 * A connection the database dropped (restart, failover) is only logged:
 * pg emits "error" on the pool (idle) or on the client (in use, after the
 * query has already failed), and with no listener that ends the process.
 * The pool replaces it on the next query. Once we closed the pool ourselves
 * (comDb's end, where the Worker reports "This socket has been closed.")
 * there is nothing to say.
 */
const semDerrubar = (pool: Pool) => {
  const log = (e: Error) => {
    if (!pool.ending) console.error("conexão caiu", e.message);
  };
  pool.on("error", log);
  pool.on("connect", (c) => c.on("error", log));
  marcarConsultas(pool);
  pool.on("connect", marcarConsultas);
};

/** Per comFalhaDoBanco call: a query answered; a transient failure. */
type Marca = { respondeu: boolean; falha?: unknown };
const consultas = new AsyncLocalStorage<Marca>();

/**
 * Wraps query (the pool's, for plain queries, and each client's, for
 * transactions) to note, for the caller's comFalhaDoBanco, how it ended. The
 * mark is taken when the query is sent, never in pg's callbacks, which run in
 * whichever request opened the socket.
 */
function marcarConsultas(o: { query: Pool["query"] }) {
  const query = o.query as (...a: unknown[]) => unknown;
  o.query = function (this: unknown, ...a: unknown[]) {
    const marca = consultas.getStore();
    const r = query.apply(this, a);
    if (marca && r instanceof Promise) {
      r.then(
        () => {
          marca.respondeu = true;
        },
        (e: unknown) => {
          if (transitorio(e)) marca.falha ??= e;
        },
      );
    }
    return r;
  } as Pool["query"];
}

/**
 * Runs fn (a Better Auth route): when the database failed under it, the
 * request fails with that, whatever Better Auth answered (it reads a failed
 * session lookup as "no session", a 401) or threw. A transient failure is
 * safe to try again, unless the route writes and a query had already
 * answered: then the write may have landed, a ResultadoIncerto.
 */
export async function comFalhaDoBanco(
  escreve: boolean,
  fn: () => Promise<Response>,
) {
  const marca: Marca = { respondeu: false };
  const falhou = (e: unknown) =>
    escreve && marca.respondeu ? new ResultadoIncerto(e) : e;
  let r: Response;
  try {
    r = await consultas.run(marca, fn);
  } catch (e) {
    throw transitorio(e) || marca.falha ? falhou(marca.falha ?? e) : e;
  }
  // A redirect (OAuth callback) carries the session cookie: keep it.
  if (r.status >= 400 && marca.falha) throw falhou(marca.falha);
  return r;
}

export function createDb(url = env.DATABASE_URL) {
  const db = drizzle(url, { schema });
  semDerrubar(db.$client);
  return db;
}

type Db = ReturnType<typeof createDb>;

const doRequest = new AsyncLocalStorage<Db>();
let global: Db | undefined;
const processo = () => {
  global ??= createDb();
  return global;
};

/**
 * The database of the current request: one process-wide pool on Node, a pool
 * per request/event inside comDb (Workers cannot reuse a socket across
 * requests). Created on first use, so importing this opens nothing.
 */
export const db = new Proxy({} as Db, {
  get(_, chave) {
    const atual = doRequest.getStore() ?? processo();
    const valor = Reflect.get(atual, chave, atual);
    return typeof valor === "function" ? valor.bind(atual) : valor;
  },
});

/**
 * Runs fn with its own pool on url (a Hyperdrive connection string) and
 * closes it after; every `db` use inside fn, however deep, goes through it.
 */
export async function comDb<T>(url: string, fn: () => Promise<T>) {
  // ponytail: 5 connections per request, Hyperdrive pools the rest. A
  // connection not open in 3 s fails instead of hanging until the Worker's
  // own limit; withTenant tries 3 times, so a database down answers in ~9 s.
  const pool = new Pool({
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: 3_000,
  });
  semDerrubar(pool);
  try {
    return await doRequest.run(drizzle(pool, { schema }), fn);
  } finally {
    await pool.end();
  }
}
