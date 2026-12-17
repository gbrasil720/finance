import { MSG_NAO_CONFIRMADA } from "@gestor-financeiro/auth/confirmacao";
import {
  hasPermission,
  type Permissions,
} from "@gestor-financeiro/auth/permissions";
import { empresaEPlano } from "@gestor-financeiro/auth/plano-empresa";
import type { Recurso, Situacao } from "@gestor-financeiro/auth/planos";
import { db } from "@gestor-financeiro/db";
import { ResultadoIncerto, transitorio } from "@gestor-financeiro/db/erros";
import { member } from "@gestor-financeiro/db/schema/auth";
import { withTenant } from "@gestor-financeiro/db/tenant";
import { ORPCError, os, ValidationError } from "@orpc/server";
import { and, eq } from "drizzle-orm";
import type { Context } from "./context";

export const o = os.$context<Context>().$meta<{
  /**
   * The handler only touches the database: run it again when Postgres
   * undoes its transaction (deadlock). Never on one that calls outside.
   */
  repetivel?: boolean;
}>({});

/** A short reference the person can quote; the log line carries it too. */
const referencia = () =>
  crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();

/**
 * Errors as the person reads them. The first zod message (already in
 * Portuguese) instead of "Input validation failed"; a database or network
 * hiccup as 503, to try again; anything else unexpected as a 500 with a
 * reference and nothing internal.
 */
/** Seconds a 503 asks the client to wait: Retry-After, and data.retryAfter. */
export const ESPERA_503 = 5;

export function erroPublico(e: unknown) {
  if (!(e instanceof ORPCError)) {
    if (transitorio(e)) {
      console.error("transitório", e);
      return new ORPCError("SERVICE_UNAVAILABLE", {
        message:
          "O servidor está instável agora. Tente de novo em alguns segundos.",
        // The browser's oRPC error has no headers to read Retry-After from.
        data: { retryAfter: ESPERA_503 },
        cause: e,
      });
    }
    const ref = referencia();
    console.error(`erro ${ref}`, e);
    return new ORPCError("INTERNAL_SERVER_ERROR", {
      message:
        e instanceof ResultadoIncerto
          ? `Não sabemos se a operação foi concluída. Confira antes de repetir (código ${ref}).`
          : `Algo deu errado do nosso lado. Se continuar, informe o código ${ref}.`,
      data: { referencia: ref },
      cause: e,
    });
  }
  if (e.code === "BAD_REQUEST" && e.cause instanceof ValidationError) {
    return new ORPCError(e.code, {
      status: e.status,
      message: e.cause.issues[0]?.message ?? e.message,
      data: { issues: e.cause.issues },
      cause: e.cause,
    });
  }
  return e;
}

export const publicProcedure = o.use(async ({ next }) => {
  try {
    return await next();
  } catch (e) {
    throw erroPublico(e);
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
export const orgProcedure = orgSemTransacao.use(
  ({ context, next, procedure }) =>
    withTenant(
      context.organizationId,
      async (tx) => await next({ context: { tx } }),
      { repetir: !!procedure["~orpc"].meta.repetivel },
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

/**
 * Sensitive actions (inviting, the tax files, API keys and webhooks) wait
 * until someone confirms the company. `data.confirmar` tells the web app to
 * open the confirmation panel.
 */
export function exigirConfirmada(empresa: { confirmacao: unknown }) {
  if (!empresa.confirmacao) {
    throw new ORPCError("FORBIDDEN", {
      message: MSG_NAO_CONFIRMADA,
      data: { confirmar: true },
    });
  }
}

export const confirmada = os
  .$context<{ empresa: { confirmacao: unknown } }>()
  .middleware(({ context, next }) => {
    exigirConfirmada(context.empresa);
    return next();
  });
