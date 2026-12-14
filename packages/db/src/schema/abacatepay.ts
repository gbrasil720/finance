import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization } from "./auth";

/**
 * The company's SaaS subscription, written only by the AbacatePay webhook.
 * No row: free trial (see situacao in @gestor-financeiro/auth/planos).
 * status: ativa | inadimplente (charge failed, still retrying) | cancelada.
 * periodoAte: end of the paid period; a cancelled plan works until then.
 */
export const assinatura = pgTable(
  "assinatura",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    plano: text("plano").notNull(),
    status: text("status").notNull(),
    periodoAte: timestamp("periodo_ate", { withTimezone: true }),
    abacatepayAssinaturaId: text("abacatepay_assinatura_id").notNull(),
    abacatepayClienteId: text("abacatepay_cliente_id"),
    abacatepayCheckoutId: text("abacatepay_checkout_id"),
    // Fiscal add-on (module 12), a separate AbacatePay subscription. Works
    // while `fiscal`, or until `fiscal_ate` after a cancellation at period end.
    fiscal: boolean("fiscal").default(false).notNull(),
    fiscalAte: timestamp("fiscal_ate", { withTimezone: true }),
    fiscalAssinaturaId: text("fiscal_assinatura_id"),
    atualizadaEm: timestamp("atualizada_em", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  () => [tenantPolicy()],
).enableRLS();

export const abacatePayWebhookEvent = pgTable("abacatepay_webhook_event", {
  eventId: text("event_id").primaryKey(),
  eventType: text("event_type").notNull(),
  payload: text("payload").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * AbacatePay subscriptions that ended (cancelled, or replaced by a new plan).
 * A late or replayed completion for one of them must not reactivate it.
 */
export const abacatePayAssinaturaEncerrada = pgTable(
  "abacatepay_assinatura_encerrada",
  {
    assinaturaId: text("assinatura_id").primaryKey(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
);
