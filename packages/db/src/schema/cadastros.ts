import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization } from "./auth";

// Cadastros are never deleted (future lançamentos reference them): set ativo=false.
const base = {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  ativo: boolean("ativo").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
};

/** Clientes e fornecedores: one row can be both. */
export const pessoa = pgTable(
  "pessoa",
  {
    ...base,
    nome: text("nome").notNull(),
    documento: text("documento"),
    cliente: boolean("cliente").default(false).notNull(),
    fornecedor: boolean("fornecedor").default(false).notNull(),
    email: text("email"),
    telefone: text("telefone"),
    // Id in the company's ERP, for idempotent upserts through the API.
    externoId: text("externo_id"),
    // Where it came from: an ERP connector (bling, omie, totvs, sap), the
    // public API or a spreadsheet import. Null: typed in Konto.
    origem: text("origem"),
  },
  (t) => [
    check(
      "pessoa_origem",
      sql`${t.origem} in ('bling', 'omie', 'totvs', 'sap', 'api', 'planilha')`,
    ),
    uniqueIndex("pessoa_org_externo_uidx")
      .on(t.organizationId, t.externoId)
      .where(sql`${t.externoId} is not null`),
    uniqueIndex("pessoa_org_documento_uidx")
      .on(t.organizationId, t.documento)
      .where(sql`${t.documento} is not null`),
    // Target of composite FKs from other modules.
    unique("pessoa_org_id_uq").on(t.organizationId, t.id),
    tenantPolicy(),
  ],
).enableRLS();

/** Plano de contas: the dotted código (ex. 4.1.02) defines hierarchy and DRE line. */
export const conta = pgTable(
  "conta",
  {
    ...base,
    codigo: text("codigo").notNull(),
    nome: text("nome").notNull(),
  },
  (t) => [
    uniqueIndex("conta_org_codigo_uidx").on(t.organizationId, t.codigo),
    // Target of composite FKs from other modules.
    unique("conta_org_id_uq").on(t.organizationId, t.id),
    tenantPolicy(),
  ],
).enableRLS();

export const centroCusto = pgTable(
  "centro_custo",
  { ...base, nome: text("nome").notNull() },
  (t) => [
    uniqueIndex("centro_custo_org_nome_uidx").on(t.organizationId, t.nome),
    // Target of composite FKs from other modules.
    unique("centro_custo_org_id_uq").on(t.organizationId, t.id),
    tenantPolicy(),
  ],
).enableRLS();

export const formaPagamento = pgTable(
  "forma_pagamento",
  { ...base, nome: text("nome").notNull() },
  (t) => [
    uniqueIndex("forma_pagamento_org_nome_uidx").on(t.organizationId, t.nome),
    tenantPolicy(),
  ],
).enableRLS();
