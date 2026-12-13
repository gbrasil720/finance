import crypto from "node:crypto";
import {
  chaveApi,
  integracaoLog,
} from "@gestor-financeiro/db/schema/integracao";
import { ORPCError } from "@orpc/server";
import { and, desc, eq, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { can, exige } from "../../index";
import { log } from "../helpers";
import { hashChave } from "./api";

// Keys and the sync log: admins only (they let systems write company data).
const admin = can({ organization: ["update"] });

const listar = admin.handler(({ context }) =>
  context.tx
    .select({
      id: chaveApi.id,
      nome: chaveApi.nome,
      prefixo: chaveApi.prefixo,
      usadaEm: chaveApi.usadaEm,
      revogadaEm: chaveApi.revogadaEm,
      createdAt: chaveApi.createdAt,
    })
    .from(chaveApi)
    .orderBy(desc(chaveApi.createdAt)),
);

/** New key; the full value is returned only here. */
const criar = admin
  .use(exige("api"))
  .input(z.object({ nome: z.string().trim().min(1, "Dê um nome").max(80) }))
  .handler(async ({ context, input }) => {
    const chave = `gf_${crypto.randomBytes(24).toString("base64url")}`;
    const [row] = await context.tx
      .insert(chaveApi)
      .values({
        organizationId: context.organizationId,
        nome: input.nome,
        prefixo: chave.slice(0, 10),
        hash: hashChave(chave),
        criadaPor: context.session.user.id,
      })
      .returning({ id: chaveApi.id });
    await log(context, "criar", "chave-api", row?.id as string, {
      nome: input.nome,
    });
    return { id: row?.id as string, chave };
  });

// Revoking stays possible in read-only mode: it only takes access away.
const revogar = can({ organization: ["update"] }, { mesmoBloqueada: true })
  .input(z.object({ id: z.uuid() }))
  .handler(async ({ context, input }) => {
    const [row] = await context.tx
      .update(chaveApi)
      .set({ revogadaEm: new Date() })
      .where(and(eq(chaveApi.id, input.id), isNull(chaveApi.revogadaEm)))
      .returning({ nome: chaveApi.nome });
    if (!row)
      throw new ORPCError("NOT_FOUND", { message: "Chave não encontrada" });
    await log(context, "revogar", "chave-api", input.id, { nome: row.nome });
    return { ok: true };
  });

/** Sync log, newest first, with only failures if asked. */
const historico = admin
  .input(
    z.object({
      apenasErros: z.boolean().default(false),
      antesDe: z.coerce.date().optional(),
      limite: z.number().int().min(1).max(100).default(50),
    }),
  )
  .handler(({ context, input }) =>
    context.tx
      .select({
        id: integracaoLog.id,
        operacao: integracaoLog.operacao,
        externoId: integracaoLog.externoId,
        ok: integracaoLog.ok,
        erro: integracaoLog.erro,
        createdAt: integracaoLog.createdAt,
        chave: chaveApi.nome,
      })
      .from(integracaoLog)
      .leftJoin(chaveApi, eq(chaveApi.id, integracaoLog.chaveId))
      .where(
        and(
          input.apenasErros ? eq(integracaoLog.ok, false) : undefined,
          input.antesDe
            ? lt(integracaoLog.createdAt, input.antesDe)
            : undefined,
        ),
      )
      .orderBy(desc(integracaoLog.createdAt))
      .limit(input.limite),
  );

export const integracaoModule = {
  chaves: { listar, criar, revogar },
  log: historico,
};
