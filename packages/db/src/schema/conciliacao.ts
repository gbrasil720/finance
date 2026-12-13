import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization, user } from "./auth";
import { contaFinanceira } from "./tesouraria";

/**
 * One line of an imported bank statement (OFX or CSV). It is reconciled when
 * it points at the movimento it matches; ignored lines stay out of the queue.
 */
export const extratoLinha = pgTable(
  "extrato_linha",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contaId: uuid("conta_id").notNull(),
    data: date("data").notNull(),
    valor: bigint("valor", { mode: "number" }).notNull(),
    descricao: text("descricao").notNull(),
    // Dedupe key: the bank's FITID, else date|amount|text|nth occurrence.
    chave: text("chave").notNull(),
    movimentoId: uuid("movimento_id"),
    ignoradoEm: timestamp("ignorado_em", { withTimezone: true }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.contaId],
      foreignColumns: [contaFinanceira.organizationId, contaFinanceira.id],
      name: "extrato_linha_conta_fk",
    }),
    // ON DELETE SET NULL (movimento_id) is added by hand in the migration:
    // deleting a movement un-reconciles its line.
    check("extrato_linha_valor_nao_zero", sql`${t.valor} <> 0`),
    unique("extrato_linha_chave_uq").on(t.organizationId, t.contaId, t.chave),
    // A movement reconciles at most one statement line.
    unique("extrato_linha_movimento_uq").on(t.organizationId, t.movimentoId),
    index("extrato_linha_conta_data_idx").on(t.contaId, t.data),
    tenantPolicy(),
  ],
).enableRLS();
