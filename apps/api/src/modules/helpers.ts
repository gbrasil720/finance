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

/** Unique-index violations become a readable CONFLICT. */
export async function unico<T>(query: Promise<T>, message: string) {
  try {
    return await query;
  } catch (e) {
    const code =
      (e as { code?: string; cause?: { code?: string } }).cause?.code ??
      (e as { code?: string }).code;
    if (code === "23505") throw new ORPCError("CONFLICT", { message });
    throw e;
  }
}

export function achou<T>(row: T | undefined) {
  if (!row)
    throw new ORPCError("NOT_FOUND", { message: "Cadastro não encontrado" });
  return row;
}
