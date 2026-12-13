import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization, user } from "./auth";
import { centroCusto, conta } from "./cadastros";

/**
 * Monthly target for one plan account, optionally per cost centre
 * (null = general budget, not tied to a centre). Zero targets are deleted.
 */
export const orcamento = pgTable(
  "orcamento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    ano: integer("ano").notNull(),
    mes: integer("mes").notNull(),
    contaId: uuid("conta_id").notNull(),
    centroCustoId: uuid("centro_custo_id"),
    valor: bigint("valor", { mode: "number" }).notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.contaId],
      foreignColumns: [conta.organizationId, conta.id],
      name: "orcamento_conta_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.centroCustoId],
      foreignColumns: [centroCusto.organizationId, centroCusto.id],
      name: "orcamento_centro_custo_fk",
    }),
    check("orcamento_mes", sql`${t.mes} between 1 and 12`),
    check("orcamento_ano", sql`${t.ano} between 2000 and 2100`),
    check("orcamento_valor", sql`${t.valor} > 0`),
    // One target per account, month and centre; the general budget (null
    // centre) is a slot of its own.
    unique("orcamento_slot_uq")
      .on(t.organizationId, t.ano, t.mes, t.contaId, t.centroCustoId)
      .nullsNotDistinct(),
    tenantPolicy(),
  ],
).enableRLS();
