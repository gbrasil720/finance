import {
  hasPermission,
  type Permissions,
} from "@gestor-financeiro/auth/permissions";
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
 * Requires an active company the user belongs to, and runs the handler inside
 * withTenant(): use context.tx for every tenant-table query so RLS applies.
 */
export const orgProcedure = protectedProcedure.use(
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
    return withTenant(
      organizationId,
      async (tx) =>
        await next({ context: { tx, organizationId, member: membership } }),
    );
  },
);

export function can(permissions: Permissions) {
  return orgProcedure.use(({ context, next }) => {
    if (!hasPermission(context.member.role, permissions)) {
      throw new ORPCError("FORBIDDEN");
    }
    return next();
  });
}
