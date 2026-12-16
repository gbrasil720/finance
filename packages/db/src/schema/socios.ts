import { sql } from "drizzle-orm";
import {
  check,
  index,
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
 * was created from a CNPJ lookup. `cpf`: only the six public digits, masked
 * as the Receita gives them (***123456**); null for a company partner or a
 * foreigner. Never the whole CPF.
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
    cpf: text("cpf"),
    tipo: text("tipo").notNull(),
  },
  (t) => [
    unique("socio_ordem").on(t.organizationId, t.ordem),
    check("socio_tipo", sql`${t.tipo} in ('pf', 'pj', 'estrangeiro')`),
    tenantPolicy(),
  ],
).enableRLS();

/**
 * What a member's link to the QSA is, one row per member at most.
 * socio: name and the six public CPF digits matched (not proof of identity).
 * nao_socio: the person said they are not a partner.
 * divergente / estrangeiro: came in through a partner invitation without a
 * match (or without a CPF to match) and entered as leitor, until an admin
 * reviews it (`revisadoEm`). `papel`: what a partner invitation offered;
 * null for who did not come in through one.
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
    situacao: text("situacao").notNull(),
    papel: text("papel"),
    revisadoEm: timestamp("revisado_em", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.userId] }),
    // One member per matched partner, even under concurrent acceptances.
    uniqueIndex("membro_socio_socio_unico")
      .on(t.socioId)
      .where(sql`${t.situacao} = 'socio'`),
    check(
      "membro_socio_situacao",
      sql`${t.situacao} in ('socio', 'nao_socio', 'divergente', 'estrangeiro')`,
    ),
    tenantPolicy(),
  ],
).enableRLS();

/**
 * An invitation generated for a partner. On acceptance the invitee picks
 * who they are; `resultado` is the server's check of that choice, read by
 * the accept hook: no check at all is refused; anything but 'confere'
 * enters as leitor.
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
    /** The profile the invitation offered, kept for the admin's review. */
    papel: text("papel").notNull(),
    escolhidoId: uuid("escolhido_id").references(() => socio.id, {
      onDelete: "set null",
    }),
    resultado: text("resultado"),
    /**
     * SHA-256 of the secret in the link that was copied: only who holds the
     * link can see or accept the invitation, not whoever signs up with the
     * invited e-mail. Null: not acceptable.
     */
    tokenHash: text("token_hash"),
  },
  (t) => [
    check(
      "convite_socio_resultado",
      sql`${t.resultado} in ('confere', 'divergente', 'estrangeiro')`,
    ),
    tenantPolicy(),
  ],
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

/**
 * One row per CPF check, to cap them per person and per invitation (the
 * six digits must not become a brute-force oracle). Server only.
 */
export const tentativaCpf = pgTable(
  "tentativa_cpf",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chave: text("chave").notNull(),
    em: timestamp("em", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("tentativa_cpf_chave_em").on(t.chave, t.em)],
);
