import { sql } from "drizzle-orm";
import { boolean, check, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization } from "./auth";

/**
 * The company went through (or skipped) the first-steps simulation: one row
 * per company, written once. No row: the owner is sent to /primeiros-passos.
 * plano: the plan the person picked on the paywall, null = decide later. It
 * is only an intention; the subscription itself is in `assinatura`.
 * valores: the simulation was saved as the company's own forecast.
 */
export const onboarding = pgTable(
  "onboarding",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    situacao: text("situacao").notNull(),
    plano: text("plano"),
    valores: boolean("valores").default(false).notNull(),
    concluidoEm: timestamp("concluido_em", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check("onboarding_situacao", sql`${t.situacao} in ('concluido', 'pulado')`),
    tenantPolicy(),
  ],
).enableRLS();
