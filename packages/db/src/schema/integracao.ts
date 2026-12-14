import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization, user } from "./auth";

/**
 * API keys for ERP integrations. Only a SHA-256 hash is stored; the key is
 * shown once. `prefixo` (first characters) lets people tell keys apart.
 */
export const chaveApi = pgTable(
  "chave_api",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    prefixo: text("prefixo").notNull(),
    hash: text("hash").notNull().unique(),
    criadaPor: text("criada_por").references(() => user.id, {
      onDelete: "set null",
    }),
    usadaEm: timestamp("usada_em", { withTimezone: true }),
    revogadaEm: timestamp("revogada_em", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  () => [tenantPolicy()],
).enableRLS();

/**
 * Requests of the current one-minute window per API key, shared by every API
 * instance. One row per key, reset when the window turns. No RLS and no grant
 * to app_tenant: only the owner pool touches it.
 */
export const limiteApi = pgTable("limite_api", {
  chaveId: uuid("chave_id")
    .primaryKey()
    .references(() => chaveApi.id, { onDelete: "cascade" }),
  janela: timestamp("janela", { withTimezone: true }).notNull(),
  n: integer("n").notNull(),
});

/** One line per API write: what the ERP sent and why it failed, if it did. */
export const integracaoLog = pgTable(
  "integracao_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    chaveId: uuid("chave_id").references(() => chaveApi.id, {
      onDelete: "set null",
    }),
    operacao: text("operacao").notNull(),
    externoId: text("externo_id"),
    ok: boolean("ok").notNull(),
    erro: text("erro"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("integracao_log_org_data_idx").on(t.organizationId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();

/**
 * Outbound webhook: the server POSTs the títulos changed since `cursor` (same
 * shape as GET /api/v1/titulos), signed with `segredo` (HMAC-SHA256). A
 * failure keeps the cursor and retries with backoff from `proxima_em`.
 */
export const webhookEndpoint = pgTable(
  "webhook_endpoint",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    segredo: text("segredo").notNull(),
    cursor: text("cursor"),
    falhas: integer("falhas").default(0).notNull(),
    proximaEm: timestamp("proxima_em", { withTimezone: true })
      .defaultNow()
      .notNull(),
    ultimoStatus: integer("ultimo_status"),
    ultimoErro: text("ultimo_erro"),
    ultimaEntregaEm: timestamp("ultima_entrega_em", { withTimezone: true }),
    criadoPor: text("criado_por").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("webhook_endpoint_proxima_idx").on(t.proximaEm),
    tenantPolicy(),
  ],
).enableRLS();
