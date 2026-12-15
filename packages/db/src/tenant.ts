import { sql } from "drizzle-orm";
import { desfeitaPeloBanco, ResultadoIncerto, transitorio } from "./erros";
import { db } from "./index";
import { auditLog } from "./schema/audit";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Runs fn in a transaction scoped to one tenant: drops to the app_tenant role
 * (no BYPASSRLS, not table owner) so RLS policies apply even when the pool
 * connects as a superuser, and sets app.org_id for the policies.
 */
export async function withTenant<T>(
  organizationId: string,
  fn: (tx: Tx) => Promise<T>,
  {
    repetir = false,
  }: {
    /**
     * fn only touches the database: run it again when Postgres undoes the
     * transaction (deadlock, serialization). Never for fn that calls
     * outside (a payment, an e-mail, an ERP): that would happen twice.
     */
    repetir?: boolean;
  } = {},
) {
  const inicio = Date.now();
  for (let tentativa = 1; ; tentativa++) {
    let comecou = false;
    /** fn finished and its transaction wrote: only the COMMIT is left. */
    let gravando = false;
    try {
      return await db.transaction(async (tx) => {
        await tx.execute(sql`set local role app_tenant`);
        await tx.execute(
          sql`select set_config('app.org_id', ${organizationId}, true)`,
        );
        comecou = true;
        const r = await fn(tx);
        // ponytail: one more round trip per transaction, to know whether a
        // failed COMMIT could have kept anything.
        const { rows } = await tx.execute<{ escreveu: boolean }>(
          sql`select txid_current_if_assigned() is not null as escreveu`,
        );
        gravando = !!rows[0]?.escreveu;
        return r;
      });
    } catch (e) {
      if (comecou && desfeitaPeloBanco(e)) {
        if (!repetir || tentativa >= 3) throw e;
      } else if (gravando && transitorio(e)) {
        // Before COMMIT a dropped connection rolls back; during it, the
        // write may have landed.
        throw new ResultadoIncerto(e);
      } else if (
        // Before fn nothing was done: a connection that failed to open or
        // dropped then is always safe to try again, within ~8 s in all.
        comecou ||
        !transitorio(e) ||
        tentativa >= 3 ||
        Date.now() - inicio > 8_000
      ) {
        throw e;
      }
      // 50-100 ms, then 100-200 ms.
      await new Promise((r) =>
        setTimeout(r, 50 * 2 ** (tentativa - 1) * (1 + Math.random())),
      );
    }
  }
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
