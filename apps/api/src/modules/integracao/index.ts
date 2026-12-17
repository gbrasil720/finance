import crypto from "node:crypto";
import {
  chaveApi,
  integracaoLog,
  webhookEndpoint,
} from "@gestor-financeiro/db/schema/integracao";
import { ORPCError } from "@orpc/server";
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { can, confirmada, exige } from "../../index";
import { log } from "../helpers";
import { hashChave } from "./api";
import { erpModule } from "./erp";
import { enviar, novoSegredo, urlValida } from "./webhooks";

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
  .use(confirmada)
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

const webhookColunas = {
  id: webhookEndpoint.id,
  url: webhookEndpoint.url,
  falhas: webhookEndpoint.falhas,
  ultimoStatus: webhookEndpoint.ultimoStatus,
  ultimoErro: webhookEndpoint.ultimoErro,
  ultimaEntregaEm: webhookEndpoint.ultimaEntregaEm,
  createdAt: webhookEndpoint.createdAt,
};

const webhookUrl = z
  .string()
  .trim()
  .max(500)
  .refine(urlValida, "Use uma URL https pública");

const webhooks = {
  // Listed while blocked too, so endpoints can still be removed.
  listar: can({ organization: ["update"] }, { mesmoBloqueada: true }).handler(
    ({ context }) =>
      context.tx
        .select(webhookColunas)
        .from(webhookEndpoint)
        .orderBy(desc(webhookEndpoint.createdAt)),
  ),

  /**
   * New endpoint; the signing secret is returned only here. Deliveries start
   * from now: títulos changed before it was added are not sent.
   */
  criar: admin
    .use(exige("api"))
    .use(confirmada)
    .input(z.object({ url: webhookUrl }))
    .handler(async ({ context, input }) => {
      // Serializes creations of one company so the limit holds.
      await context.tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`webhooks:${context.organizationId}`}))`,
      );
      const n = await context.tx.$count(webhookEndpoint);
      if (n >= 5) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Limite de 5 webhooks por empresa",
        });
      }
      const segredo = novoSegredo();
      const agora = new Date().toISOString();
      const [row] = await context.tx
        .insert(webhookEndpoint)
        .values({
          organizationId: context.organizationId,
          url: input.url,
          segredo,
          cursor: `${agora}_00000000-0000-0000-0000-000000000000`,
          criadoPor: context.session.user.id,
        })
        .returning(webhookColunas);
      const criado = row as NonNullable<typeof row>;
      await log(context, "criar", "webhook", criado.id, { url: input.url });
      return { ...criado, segredo };
    }),

  remover: can({ organization: ["update"] }, { mesmoBloqueada: true })
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context, input }) => {
      const [row] = await context.tx
        .delete(webhookEndpoint)
        .where(eq(webhookEndpoint.id, input.id))
        .returning({ id: webhookEndpoint.id, url: webhookEndpoint.url });
      if (!row) throw new ORPCError("NOT_FOUND");
      await log(context, "remover", "webhook", row.id, { url: row.url });
    }),

  /** Sends a signed `ping` now and returns what the receiver answered. */
  testar: admin
    .use(exige("api"))
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context, input }) => {
      const [w] = await context.tx
        .select()
        .from(webhookEndpoint)
        .where(eq(webhookEndpoint.id, input.id));
      if (!w) throw new ORPCError("NOT_FOUND");
      try {
        const status = await enviar(w.url, w.segredo, {
          evento: "ping",
          empresa: context.organizationId,
        });
        return { ok: status >= 200 && status < 300, status, erro: null };
      } catch (e) {
        return {
          ok: false,
          status: null,
          erro: e instanceof Error ? e.message : "Falha na entrega",
        };
      }
    }),
};

export const integracaoModule = {
  chaves: { listar, criar, revogar },
  webhooks,
  log: historico,
  erp: erpModule,
};
