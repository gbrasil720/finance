import { sql } from "drizzle-orm";
import {
  check,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { invitation, organization, user } from "./auth";

/**
 * The company's partners (QSA) as the Receita listed them when the company
 * was created from a CNPJ lookup: names and qualifications, public data. No
 * CPF, not even the masked digits: they prove nothing.
 */
export const socio = pgTable(
  "socio",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    ordem: integer("ordem").notNull(),
    nome: text("nome").notNull(),
    qualificacao: text("qualificacao"),
    tipo: text("tipo").notNull(),
  },
  (t) => [
    unique("socio_ordem").on(t.organizationId, t.ordem),
    check("socio_tipo", sql`${t.tipo} in ('pf', 'pj', 'estrangeiro')`),
    tenantPolicy(),
  ],
).enableRLS();

/**
 * What a member declared about the QSA, one row per member at most: the
 * partner they say they are (`socioId`), or null for "não sou sócio". A
 * declaration grants nothing; an admin can undo it. One member per partner.
 */
export const membroSocio = pgTable(
  "membro_socio",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    socioId: uuid("socio_id").references(() => socio.id, {
      onDelete: "set null",
    }),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.userId] }),
    uniqueIndex("membro_socio_socio_unico")
      .on(t.socioId)
      .where(sql`${t.socioId} is not null`),
    tenantPolicy(),
  ],
).enableRLS();

/**
 * An invitation generated for a partner. The admin who copies the link
 * vouches for who receives it: the link carries a secret, kept here only as
 * its SHA-256, and only convite.aceitar (which needs it) sets `aceiteEm`;
 * the accept hook refuses a partner invitation without it.
 */
export const conviteSocio = pgTable(
  "convite_socio",
  {
    invitationId: text("invitation_id")
      .primaryKey()
      .references(() => invitation.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    socioId: uuid("socio_id").references(() => socio.id, {
      onDelete: "set null",
    }),
    tokenHash: text("token_hash").notNull(),
    aceiteEm: timestamp("aceite_em", { withTimezone: true }),
  },
  () => [tenantPolicy()],
).enableRLS();

/**
 * The QSA of the last lookup of each CNPJ (public Receita data), so the
 * company created from it keeps the partners without the browser sending
 * them back. Server only: no tenant, no grant to app_tenant.
 */
export const consultaCnpj = pgTable("consulta_cnpj", {
  cnpj: text("cnpj").primaryKey(),
  socios: jsonb("socios").notNull(),
  consultadoEm: timestamp("consultado_em", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
