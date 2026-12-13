import { db } from "@gestor-financeiro/db";
import { assinatura } from "@gestor-financeiro/db/schema/abacatepay";
import { organization } from "@gestor-financeiro/db/schema/auth";
import { eq } from "drizzle-orm";
import { situacao } from "./planos";

/** The company's plan right now (trial, active, read-only). Server only. */
export async function planoDaEmpresa(organizationId: string) {
  const [row] = await db
    .select({ criadaEm: organization.createdAt, a: assinatura })
    .from(organization)
    .leftJoin(assinatura, eq(assinatura.organizationId, organization.id))
    .where(eq(organization.id, organizationId));
  return situacao(row?.a ?? null, row?.criadaEm ?? new Date(0));
}
