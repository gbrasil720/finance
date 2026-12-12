import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization, user } from "./auth";

export const tiposConta = [
  "corrente",
  "poupanca",
  "caixa",
  "cartao",
  "investimento",
] as const;
export const tipoConta = pgEnum("tipo_conta", tiposConta);

// Money is always integer centavos: no floating point anywhere.
const centavos = (name: string) => bigint(name, { mode: "number" });

/** Contas bancárias, caixas e cartões. Saldo = saldo inicial + movimentos. */
export const contaFinanceira = pgTable(
  "conta_financeira",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    tipo: tipoConta("tipo").notNull(),
    banco: text("banco"),
    agencia: text("agencia"),
    numero: text("numero"),
    saldoInicial: centavos("saldo_inicial").default(0).notNull(),
    dataSaldoInicial: date("data_saldo_inicial").notNull(),
    ativo: boolean("ativo").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    // Target of movimento's composite FK: a movement can only point at an
    // account of its own company, whatever id the client sends.
    unique("conta_financeira_org_id_uq").on(t.organizationId, t.id),
    unique("conta_financeira_org_nome_uq").on(t.organizationId, t.nome),
    tenantPolicy(),
  ],
).enableRLS();

/** Lançamento no extrato interno. Positive = entrada, negative = saída. */
export const movimento = pgTable(
  "movimento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contaId: uuid("conta_id").notNull(),
    data: date("data").notNull(),
    valor: centavos("valor").notNull(),
    descricao: text("descricao").notNull(),
    // Both legs of a transfer share this id.
    transferenciaId: uuid("transferencia_id"),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.contaId],
      foreignColumns: [contaFinanceira.organizationId, contaFinanceira.id],
      name: "movimento_conta_fk",
    }),
    check("movimento_valor_nao_zero", sql`${t.valor} <> 0`),
    index("movimento_conta_data_idx").on(t.contaId, t.data),
    index("movimento_transferencia_idx").on(t.transferenciaId),
    unique("movimento_org_id_uq").on(t.organizationId, t.id),
    tenantPolicy(),
  ],
).enableRLS();
