import {
  hasPermission,
  type Permissions,
} from "@gestor-financeiro/auth/permissions";
import { empresaEPlano } from "@gestor-financeiro/auth/plano-empresa";
import type { Recurso, Situacao } from "@gestor-financeiro/auth/planos";
import { db } from "@gestor-financeiro/db";
import { member } from "@gestor-financeiro/db/schema/auth";
import { withTenant } from "@gestor-financeiro/db/tenant";
import { ORPCError, os, ValidationError } from "@orpc/server";
import { and, eq } from "drizzle-orm";
import type { Context } from "./context";

export const o = os.$context<Context>();

/** Surfaces the first zod message (already in Portuguese) instead of "Input validation failed". */
export const publicProcedure = o.use(async ({ next }) => {
  try {
    return await next();
  } catch (e) {
    if (
      e instanceof ORPCError &&
      e.code === "BAD_REQUEST" &&
      e.cause instanceof ValidationError
    ) {
      throw new ORPCError(e.code, {
        status: e.status,
        message: e.cause.issues[0]?.message ?? e.message,
        data: { issues: e.cause.issues },
        cause: e.cause,
      });
    }
    throw e;
  }
});

const requireAuth = o.middleware(async ({ context, next }) => {
  if (!context.session?.user) {
    throw new ORPCError("UNAUTHORIZED");
  }
  return next({
    context: {
      session: context.session,
    },
  });
});

export const protectedProcedure = publicProcedure.use(requireAuth);

/**
 * Requires an active company the user belongs to. No tenant transaction:
 * for a handler that waits on an outside service, which must not hold a
 * pool client meanwhile. Open short ones with withTenant(organizationId).
 */
export const orgSemTransacao = protectedProcedure.use(
  async ({ context, next }) => {
    const organizationId = context.session.session.activeOrganizationId;
    if (!organizationId) {
      throw new ORPCError("FORBIDDEN", { message: "Nenhuma empresa ativa" });
    }
    const membership = await db.query.member.findFirst({
      where: and(
        eq(member.organizationId, organizationId),
        eq(member.userId, context.session.user.id),
      ),
    });
    if (!membership) {
      throw new ORPCError("FORBIDDEN");
    }
    const { plano, empresa } = await empresaEPlano(organizationId);
    return next({
      context: { organizationId, member: membership, plano, empresa },
    });
  },
);

/**
 * Requires an active company the user belongs to, and runs the handler inside
 * withTenant(): use context.tx for every tenant-table query so RLS applies.
 */
export const orgProcedure = orgSemTransacao.use(({ context, next }) =>
  withTenant(
    context.organizationId,
    async (tx) => await next({ context: { tx } }),
  ),
);

/**
 * The permissions check of can(), for a procedure built on another base
 * (orgSemTransacao).
 */
export const permitir = (
  permissions: Permissions,
  { mesmoBloqueada = false } = {},
) =>
  os
    .$context<{ member: { role: string }; plano: Situacao }>()
    .middleware(({ context, next }) => {
      if (!hasPermission(context.member.role, permissions)) {
        throw new ORPCError("FORBIDDEN");
      }
      // Read-only once the trial ends or the subscription lapses; paying stays open.
      const escrita =
        !mesmoBloqueada &&
        Object.keys(permissions).some(
          (k) => !["relatorio", "auditoria", "plano"].includes(k),
        );
      if (escrita && context.plano.bloqueada) {
        throw new ORPCError("PAYMENT_REQUIRED", {
          status: 402,
          message: "Assinatura inativa: assine um plano para voltar a editar",
        });
      }
      return next();
    });

/**
 * Requires the permissions. `mesmoBloqueada`: also allowed in read-only mode
 * (actions that only reduce access, like revoking a key).
 */
export function can(
  permissions: Permissions,
  opcoes: { mesmoBloqueada?: boolean } = {},
) {
  return orgProcedure.use(permitir(permissions, opcoes));
}

/** Feature that not every plan includes. */
export const exige = (recurso: Recurso) =>
  os.$context<{ plano: Situacao }>().middleware(({ context, next }) => {
    if (!context.plano.recursos.includes(recurso)) {
      throw new ORPCError("FORBIDDEN", {
        message: `Recurso fora do plano ${context.plano.nome}`,
      });
    }
    return next();
  });
