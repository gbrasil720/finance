import { pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization, user } from "./auth";

/**
 * The Google spreadsheet a user exported the company's reports to. Reused on
 * every export and refreshed by the server, so Looker Studio reports built on
 * it stay current. `erro` holds the last refresh failure.
 */
export const planilhaGoogle = pgTable(
  "planilha_google",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    spreadsheetId: text("spreadsheet_id").notNull(),
    sincronizadaEm: timestamp("sincronizada_em", { withTimezone: true })
      .defaultNow()
      .notNull(),
    erro: text("erro"),
  },
  (t) => [
    unique("planilha_google_usuario_uq").on(t.organizationId, t.userId),
    tenantPolicy(),
  ],
).enableRLS();
