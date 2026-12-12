import { isValidCnpj, normalizeCnpj } from "@gestor-financeiro/auth/cnpj";
import { auditLog } from "@gestor-financeiro/db/schema/audit";
import { user } from "@gestor-financeiro/db/schema/auth";
import { ORPCError } from "@orpc/server";
import { desc, eq, lt } from "drizzle-orm";
import { z } from "zod";
import { can, protectedProcedure } from "../../index";

// ponytail: in-memory, per instance; move to Redis/Postgres if we scale out.
const lookups = new Map<string, number[]>();
function allowLookup(userId: string, limit = 10, windowMs = 60_000) {
  const now = Date.now();
  const recent = (lookups.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) return false;
  recent.push(now);
  lookups.set(userId, recent);
  return true;
}

const consultarCnpj = protectedProcedure
  .input(z.object({ cnpj: z.string().max(32) }))
  .handler(async ({ context, input }) => {
    if (!allowLookup(context.session.user.id)) {
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: "Muitas consultas. Aguarde um minuto.",
      });
    }
    if (!isValidCnpj(input.cnpj)) {
      throw new ORPCError("BAD_REQUEST", { message: "CNPJ inválido" });
    }
    const cnpj = normalizeCnpj(input.cnpj);
    const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!res?.ok) {
      throw new ORPCError("NOT_FOUND", { message: "CNPJ não encontrado" });
    }
    const data = (await res.json()) as {
      razao_social?: string;
      nome_fantasia?: string;
      opcao_pelo_simples?: boolean | null;
      opcao_pelo_mei?: boolean | null;
    };
    return {
      cnpj,
      razaoSocial: data.razao_social ?? "",
      nomeFantasia: data.nome_fantasia ?? "",
      regimeSugerido: data.opcao_pelo_mei
        ? "mei"
        : data.opcao_pelo_simples
          ? "simples"
          : null,
    };
  });

const auditoria = can({ auditoria: ["ver"] })
  .input(
    z.object({
      antesDe: z.coerce.date().optional(),
      limite: z.number().int().min(1).max(100).default(50),
    }),
  )
  .handler(({ context, input }) =>
    // RLS restricts rows to the active company.
    context.tx
      .select({
        id: auditLog.id,
        organizationId: auditLog.organizationId,
        userId: auditLog.userId,
        action: auditLog.action,
        entity: auditLog.entity,
        entityId: auditLog.entityId,
        data: auditLog.data,
        createdAt: auditLog.createdAt,
        userName: user.name,
        userEmail: user.email,
      })
      .from(auditLog)
      .leftJoin(user, eq(user.id, auditLog.userId))
      .where(input.antesDe ? lt(auditLog.createdAt, input.antesDe) : undefined)
      .orderBy(desc(auditLog.createdAt))
      .limit(input.limite),
  );

export const empresaModule = { consultarCnpj, auditoria };
