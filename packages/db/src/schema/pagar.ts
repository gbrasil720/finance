import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization, user } from "./auth";
import { centroCusto, conta, pessoa } from "./cadastros";
import { contaFinanceira, movimento } from "./tesouraria";

export const naturezaTitulo = pgEnum("natureza_titulo", ["pagar", "receber"]);

/**
 * Conta a pagar (and, in module 5, a receber). Status is derived from the
 * dates below, never stored: cancelado_em, pago_em, approval, vencimento.
 */
export const titulo = pgTable(
  "titulo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    natureza: naturezaTitulo("natureza").notNull(),
    descricao: text("descricao").notNull(),
    pessoaId: uuid("pessoa_id"),
    valor: bigint("valor", { mode: "number" }).notNull(),
    vencimento: date("vencimento").notNull(),
    competencia: date("competencia"),
    contaId: uuid("conta_id"),
    centroCustoId: uuid("centro_custo_id"),
    contaFinanceiraId: uuid("conta_financeira_id"),
    documento: text("documento"),
    observacao: text("observacao"),
    // Natureza do rendimento for the EFD-Reinf (R-4010/R-4020 natRend), when
    // IRRF is withheld; codes in auth/natureza-rendimento.ts.
    naturezaRendimento: text("natureza_rendimento"),
    // Installments and recurrences share grupo_id.
    grupoId: uuid("grupo_id"),
    parcela: integer("parcela").default(1).notNull(),
    parcelas: integer("parcelas").default(1).notNull(),
    // Fixed at creation from the company's limit, so later limit changes do
    // not rewrite history.
    requerAprovacao: boolean("requer_aprovacao").default(false).notNull(),
    aprovadoEm: timestamp("aprovado_em", { withTimezone: true }),
    aprovadoPor: text("aprovado_por").references(() => user.id, {
      onDelete: "set null",
    }),
    pagoEm: date("pago_em"),
    movimentoId: uuid("movimento_id"),
    canceladoEm: timestamp("cancelado_em", { withTimezone: true }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    // Id in the company's ERP, for idempotent upserts through the API.
    externoId: text("externo_id"),
    // The ERP connector that imported it (omie, bling, …): only that
    // connector sends its payments back. Null from the app or the API.
    erpOrigem: text("erp_origem"),
    // Which account of that ERP (contaDe: same ERP, another database or
    // company is another account). A sync of another account neither
    // overwrites it nor sends its payments.
    erpConta: text("erp_conta"),
    // Set on a withholding guide: the título the tax was withheld from. It
    // stays when the guide is cancelled, so the ERP still sees where it came
    // from (retencao.guia_id points at the current guide only).
    origemId: uuid("origem_id").references((): AnyPgColumn => titulo.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    // Any change (payment, reversal, edit): the ERP pulls what changed since.
    // Stamped by the trigger titulo_carimbo (milliseconds, like the API cursor).
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .defaultNow()
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    // Composite FKs: every reference stays inside the same company.
    foreignKey({
      columns: [t.organizationId, t.pessoaId],
      foreignColumns: [pessoa.organizationId, pessoa.id],
      name: "titulo_pessoa_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.contaId],
      foreignColumns: [conta.organizationId, conta.id],
      name: "titulo_conta_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.centroCustoId],
      foreignColumns: [centroCusto.organizationId, centroCusto.id],
      name: "titulo_centro_custo_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.contaFinanceiraId],
      foreignColumns: [contaFinanceira.organizationId, contaFinanceira.id],
      name: "titulo_conta_financeira_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.movimentoId],
      foreignColumns: [movimento.organizationId, movimento.id],
      name: "titulo_movimento_fk",
    }),
    check("titulo_valor_positivo", sql`${t.valor} > 0`),
    check(
      "titulo_natureza_rendimento",
      sql`${t.naturezaRendimento} ~ '^[0-9]{5}$'`,
    ),
    check(
      "titulo_parcela_valida",
      sql`${t.parcela} between 1 and ${t.parcelas}`,
    ),
    check(
      "titulo_pago_tem_movimento",
      sql`(${t.pagoEm} is null) = (${t.movimentoId} is null)`,
    ),
    index("titulo_org_natureza_vencimento_idx").on(
      t.organizationId,
      t.natureza,
      t.vencimento,
    ),
    index("titulo_grupo_idx").on(t.grupoId),
    // Suggestion: the last natureza used for the same supplier.
    index("titulo_org_pessoa_natureza_idx")
      .on(t.organizationId, t.pessoaId, t.createdAt)
      .where(sql`${t.naturezaRendimento} is not null`),
    uniqueIndex("titulo_org_externo_uidx")
      .on(t.organizationId, t.externoId)
      .where(sql`${t.externoId} is not null`),
    index("titulo_org_atualizado_idx").on(t.organizationId, t.atualizadoEm),
    tenantPolicy(),
  ],
).enableRLS();

/** Per-company finance settings. null limit = no approval step. */
export const configFinanceira = pgTable(
  "config_financeira",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    limiteAprovacao: bigint("limite_aprovacao", { mode: "number" }),
  },
  () => [tenantPolicy()],
).enableRLS();

/**
 * A tax withheld on a service título (IRRF, CSRF, INSS, ISS). On a conta a
 * pagar the company owes it to the government: guia_id is the título a pagar
 * launched for it. On a conta a receber it was withheld by the client and is
 * a credit to offset. valor 0 = waived (CSRF up to R$ 10).
 */
export const retencao = pgTable(
  "retencao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    tituloId: uuid("titulo_id")
      .notNull()
      .references(() => titulo.id, { onDelete: "cascade" }),
    tributo: text("tributo").notNull(),
    aliquota: integer("aliquota").notNull(), // hundredths of a percent
    base: bigint("base", { mode: "number" }).notNull(),
    valor: bigint("valor", { mode: "number" }).notNull(),
    guiaId: uuid("guia_id").references(() => titulo.id),
  },
  (t) => [
    check(
      "retencao_tributo",
      sql`${t.tributo} in ('irrf', 'csrf', 'inss', 'iss')`,
    ),
    check("retencao_valores", sql`${t.aliquota} > 0 and ${t.valor} >= 0`),
    uniqueIndex("retencao_titulo_tributo_uidx").on(t.tituloId, t.tributo),
    index("retencao_guia_idx").on(t.guiaId),
    tenantPolicy(),
  ],
).enableRLS();
