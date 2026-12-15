import { AsyncLocalStorage } from "node:async_hooks";
import { env } from "@gestor-financeiro/env/server";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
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
};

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
