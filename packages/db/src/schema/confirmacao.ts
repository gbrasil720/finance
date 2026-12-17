import {
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";

/**
 * A challenge the browser signs with the company's e-CNPJ certificate.
 * Single use (deleted when checked), short-lived, bound to the person and
 * to the company, or to the CNPJ alone before the company exists (a CNPJ
 * another account registered). Only its SHA-256 is kept. Server only.
 */
export const confirmacaoDesafio = pgTable("confirmacao_desafio", {
  nonceHash: text("nonce_hash").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  organizationId: text("organization_id").references(() => organization.id, {
    onDelete: "cascade",
  }),
  cnpj: text("cnpj").notNull(),
  expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
});

/**
 * A certificate check made before the company exists: lets this person
 * create their own company with this CNPJ (taken by another account), born
 * confirmed. Consumed by the creation. Server only.
 */
export const confirmacaoProva = pgTable(
  "confirmacao_prova",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    cnpj: text("cnpj").notNull(),
    // Who the certificate names (subject, serial, issuer), for the audit.
    certificado: jsonb("certificado").notNull(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.cnpj] })],
);
