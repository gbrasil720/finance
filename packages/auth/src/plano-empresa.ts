import { db } from "@gestor-financeiro/db";
import { assinatura } from "@gestor-financeiro/db/schema/abacatepay";
import { organization } from "@gestor-financeiro/db/schema/auth";
import { eq } from "drizzle-orm";
import type { RegimeTributario } from "./cnpj";
import { confirmacaoDe } from "./confirmacao";
import { situacao } from "./planos";

/** The company's plan right now plus its tax identity. Server only. */
export async function empresaEPlano(organizationId: string) {
  const [row] = await db
    .select({
      criadaEm: organization.createdAt,
      cnpj: organization.cnpj,
      regime: organization.regimeTributario,
      confirmacaoMetodo: organization.confirmacaoMetodo,
      confirmadaEm: organization.confirmadaEm,
      confirmadaCnpj: organization.confirmadaCnpj,
      a: assinatura,
    })
    .from(organization)
    .leftJoin(assinatura, eq(assinatura.organizationId, organization.id))
    .where(eq(organization.id, organizationId));
  return {
    plano: situacao(row?.a ?? null, row?.criadaEm ?? new Date(0)),
    empresa: {
      cnpj: row?.cnpj ?? "",
      regime: (row?.regime ?? "simples") as RegimeTributario,
      confirmacao: row ? confirmacaoDe(row) : null,
    },
  };
}

/** The company's plan right now (trial, active, read-only). Server only. */
export async function planoDaEmpresa(organizationId: string) {
  return (await empresaEPlano(organizationId)).plano;
}
