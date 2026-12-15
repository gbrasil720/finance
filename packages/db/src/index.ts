import { AsyncLocalStorage } from "node:async_hooks";
import { env } from "@gestor-financeiro/env/server";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export function createDb(url = env.DATABASE_URL) {
  return drizzle(url, { schema });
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
  // connection not open in 10 s fails (and is retried) instead of hanging
  // until the Worker's own limit.
  const pool = new Pool({
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: 10_000,
  });
  try {
    return await doRequest.run(drizzle(pool, { schema }), fn);
  } finally {
    await pool.end();
  }
}
