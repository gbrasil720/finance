import {
  boolean,
  index,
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
