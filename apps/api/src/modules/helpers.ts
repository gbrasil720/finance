import { recordAudit } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";

type Ctx = {
  tx: Parameters<typeof recordAudit>[0];
  organizationId: string;
  session: { user: { id: string } };
};

export function log(
  c: Ctx,
  action: string,
  entity: string,
  entityId: string,
  data?: unknown,
) {
  return recordAudit(c.tx, {
    organizationId: c.organizationId,
    userId: c.session.user.id,
    action,
    entity,
    entityId,
    data,
  });
}

/** Postgres error code, also when drizzle wraps the driver error. */
export function pgCode(e: unknown) {
  return (
    (e as { cause?: { code?: string } }).cause?.code ??
    (e as { code?: string }).code
  );
}

/** Unique-index violations become a readable CONFLICT. */
export async function unico<T>(query: Promise<T>, message: string) {
  try {
    return await query;
  } catch (e) {
    if (pgCode(e) === "23505") throw new ORPCError("CONFLICT", { message });
    throw e;
  }
}

/** Foreign-key violations become a readable BAD_REQUEST. */
export async function referencia<T>(query: Promise<T>, message: string) {
  try {
    return await query;
  } catch (e) {
    if (pgCode(e) === "23503") throw new ORPCError("BAD_REQUEST", { message });
    throw e;
  }
}

export function achou<T>(row: T | undefined) {
  if (!row)
    throw new ORPCError("NOT_FOUND", { message: "Cadastro não encontrado" });
  return row;
}

const conectores = /^(bling|omie|totvs|protheus|sap):/;

/**
 * Where a título came from: the ERP connector that imported it, the public
 * API (any other externoId) or Konto itself (typed, recurrences, guides).
 */
export function fonteTitulo(t: {
  erpOrigem: string | null;
  externoId: string | null;
}) {
  if (t.erpOrigem) return t.erpOrigem;
  const m = t.externoId ? conectores.exec(t.externoId) : null;
  if (m) return m[1] === "protheus" ? "totvs" : (m[1] as string);
  return t.externoId ? "api" : "konto";
}
