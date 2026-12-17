/**
 * "Confirmação da empresa": someone proved they represent the company. Until
 * then, inviting people, the tax files and API keys/webhooks wait. Server
 * only: the organization columns have no tenant grant.
 */
import { db } from "@gestor-financeiro/db";
import { member, organization } from "@gestor-financeiro/db/schema/auth";
import { confirmacaoProva } from "@gestor-financeiro/db/schema/confirmacao";
import {
  and,
  eq,
  gt,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";

export const metodosConfirmacao = ["certificado", "erp", "pix"] as const;
export type MetodoConfirmacao = (typeof metodosConfirmacao)[number];

export type Confirmacao = { metodo: MetodoConfirmacao; em: Date } | null;

/** Valid only while the CNPJ is the one confirmed. */
export function confirmacaoDe(o: {
  cnpj: string | null;
  confirmacaoMetodo: string | null;
  confirmadaEm: Date | null;
  confirmadaCnpj: string | null;
}): Confirmacao {
  return o.cnpj &&
    o.confirmadaCnpj === o.cnpj &&
    o.confirmacaoMetodo &&
    o.confirmadaEm
    ? { metodo: o.confirmacaoMetodo as MetodoConfirmacao, em: o.confirmadaEm }
    : null;
}

export async function confirmacaoDaEmpresa(organizationId: string) {
  const [o] = await db
    .select({
      cnpj: organization.cnpj,
      confirmacaoMetodo: organization.confirmacaoMetodo,
      confirmadaEm: organization.confirmadaEm,
      confirmadaCnpj: organization.confirmadaCnpj,
    })
    .from(organization)
    .where(eq(organization.id, organizationId));
  return o ? confirmacaoDe(o) : null;
}

/**
 * Confirms the company by `metodo`, provided its CNPJ is still `cnpj`. An
 * earlier confirmation of the same CNPJ stays (the first proof is kept).
 * True when this call confirmed it.
 */
export async function confirmarEmpresa(
  organizationId: string,
  cnpj: string,
  metodo: MetodoConfirmacao,
  userId: string | null,
) {
  const linhas = await db
    .update(organization)
    .set({
      confirmacaoMetodo: metodo,
      confirmadaEm: new Date(),
      confirmadaCnpj: cnpj,
      confirmadaPor: userId,
    })
    .where(
      and(
        eq(organization.id, organizationId),
        eq(organization.cnpj, cnpj),
        or(
          isNull(organization.confirmadaCnpj),
          ne(organization.confirmadaCnpj, cnpj),
        ),
      ),
    )
    .returning({ id: organization.id });
  return linhas.length > 0;
}

/** A new CNPJ undoes the confirmation: going back needs new proof. */
export async function desfazerConfirmacao(organizationId: string) {
  await db
    .update(organization)
    .set({
      confirmacaoMetodo: null,
      confirmadaEm: null,
      confirmadaCnpj: null,
      confirmadaPor: null,
    })
    .where(eq(organization.id, organizationId));
}

/**
 * Another account has a CONFIRMED company with this CNPJ (one this person is
 * not a member of). An unconfirmed one proves nothing and blocks nobody: any
 * of them may confirm later. `exceto`: the company being edited.
 */
export async function cnpjDeOutraConta(
  cnpj: string,
  userId: string,
  exceto?: string,
) {
  const n = await db.$count(
    organization,
    and(
      eq(organization.cnpj, cnpj),
      // Same rule as confirmacaoDe.
      eq(organization.confirmadaCnpj, cnpj),
      isNotNull(organization.confirmacaoMetodo),
      isNotNull(organization.confirmadaEm),
      exceto ? ne(organization.id, exceto) : undefined,
      notExists(
        db
          .select({ x: sql`1` })
          .from(member)
          .where(
            and(
              eq(member.organizationId, organization.id),
              eq(member.userId, userId),
            ),
          ),
      ),
    ),
  );
  return n > 0;
}

/** A certificate check this person made for `cnpj`, still valid. */
export async function provaValida(userId: string, cnpj: string) {
  const [p] = await db
    .select()
    .from(confirmacaoProva)
    .where(
      and(
        eq(confirmacaoProva.userId, userId),
        eq(confirmacaoProva.cnpj, cnpj),
        gt(confirmacaoProva.expiraEm, new Date()),
      ),
    );
  return p ?? null;
}

/** Takes the proof (single use); null when there is none. */
export async function consumirProva(userId: string, cnpj: string) {
  const [p] = await db
    .delete(confirmacaoProva)
    .where(
      and(
        eq(confirmacaoProva.userId, userId),
        eq(confirmacaoProva.cnpj, cnpj),
        gt(confirmacaoProva.expiraEm, new Date()),
      ),
    )
    .returning();
  return p ?? null;
}

export const MSG_NAO_CONFIRMADA =
  "Confirme que você representa a empresa para continuar.";
/** Neutral: never says whether another account has this CNPJ. */
export const MSG_CNPJ_CERTIFICADO =
  "Para continuar com este CNPJ, confirme que você representa a empresa com o certificado digital.";
