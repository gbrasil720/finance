import { sql } from "drizzle-orm";
import { db } from "./index";
import { auditLog } from "./schema/audit";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Runs fn in a transaction scoped to one tenant: drops to the app_tenant role
 * (no BYPASSRLS, not table owner) so RLS policies apply even when the pool
 * connects as a superuser, and sets app.org_id for the policies.
 */
export function withTenant<T>(
  organizationId: string,
  fn: (tx: Tx) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role app_tenant`);
    await tx.execute(
      sql`select set_config('app.org_id', ${organizationId}, true)`,
    );
    return fn(tx);
  });
}

export type AuditEntry = {
  organizationId: string;
  userId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  data?: unknown;
};

export function recordAudit(tx: Tx, entry: AuditEntry) {
  return tx.insert(auditLog).values(entry);
}

export function audit(entry: AuditEntry) {
  return withTenant(entry.organizationId, (tx) => recordAudit(tx, entry));
}
