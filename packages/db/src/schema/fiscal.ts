import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantPolicy } from "./audit";
import { organization, user } from "./auth";
import { titulo } from "./pagar";

const centavos = (nome: string) =>
  bigint(nome, { mode: "number" }).default(0).notNull();

export type Participante = {
  ie: string;
  uf: string;
  codigoMunicipio: string;
  codigoPais: string;
  endereco: string;
  numero: string;
  bairro: string;
};
/** CT-e route and contract (SPED D100); see Transporte in auth/nfe. */
export type Transporte = {
  origem: string;
  destino: string;
  tipo: "0" | "1";
  frete: "0" | "1" | "2";
};
// Rate in percent, as on the XML (pIBSUF, pCBS: up to 4 decimals).
const aliquota = (nome: string) =>
  numeric(nome, { precision: 7, scale: 4, mode: "number" })
    .default(0)
    .notNull();

/**
 * An imported NF-e, CT-e (modelo 57) or NFS-e (modelo 'nfse'; module 12,
 * fiscal add-on), with the totals of its XML. On a CT-e the destinatario is
 * the tomador; on an NFS-e the emitente is the prestador.
 * lado: saida (issued by the company: sale or service rendered) or entrada
 * (bought or taken by it). An NFS-e has no items, its competência in emissao
 * and the service columns below.
 * A cancellation event sets cancelada_em; cancelled notes leave the books.
 */
export const documentoFiscal = pgTable(
  "documento_fiscal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    chave: text("chave").notNull(),
    modelo: text("modelo").notNull(),
    serie: text("serie").notNull(),
    numero: text("numero").notNull(),
    emissao: date("emissao").notNull(),
    lado: text("lado").notNull(),
    emitenteDocumento: text("emitente_documento").notNull(),
    emitenteNome: text("emitente_nome").notNull(),
    destinatarioDocumento: text("destinatario_documento").notNull(),
    destinatarioNome: text("destinatario_nome").notNull(),
    // The other party's registration (IE, address), for SPED 0150.
    // null on notes imported before it was read.
    participante: jsonb("participante").$type<Participante>(),
    // CT-e only; null on CT-e imported before it was read (import again).
    transporte: jsonb("transporte").$type<Transporte>(),
    total: centavos("total"),
    produtos: centavos("produtos"),
    baseIcms: centavos("base_icms"),
    icms: centavos("icms"),
    icmsSt: centavos("icms_st"),
    ipi: centavos("ipi"),
    pis: centavos("pis"),
    cofins: centavos("cofins"),
    // IBS/CBS destacados (LC 214/2025, group IBSCBSTot).
    ibs: centavos("ibs"),
    cbs: centavos("cbs"),
    // NFS-e (Padrão Nacional): service, ISS and federal withholdings.
    servicoCodigo: text("servico_codigo"), // cTribNac (LC 116 list)
    servicoDescricao: text("servico_descricao"),
    municipioIncidencia: text("municipio_incidencia"), // IBGE code
    municipioIncidenciaNome: text("municipio_incidencia_nome"),
    // DPS dhEmi (SPED A100 DT_DOC); emissao holds the competência.
    // null on NFS-e imported before it was read (import again).
    emitidaEm: date("emitida_em"),
    servicos: centavos("servicos"),
    baseIss: centavos("base_iss"),
    aliquotaIss: integer("aliquota_iss").default(0).notNull(), // 5.00% = 500
    iss: centavos("iss"),
    retencaoIss: text("retencao_iss"),
    irrfRetido: centavos("irrf_retido"),
    csllRetido: centavos("csll_retido"),
    inssRetido: centavos("inss_retido"),
    pisRetido: centavos("pis_retido"),
    cofinsRetido: centavos("cofins_retido"),
    descontoIncondicionado: centavos("desconto_incondicionado"),
    // Key of the NFS-e this one replaces; when that note is imported later,
    // it comes in already cancelled.
    substituida: text("substituida"),
    canceladaEm: timestamp("cancelada_em", { withTimezone: true }),
    // The ERP connector that brought the XML (bling, omie, …). Null: the
    // file was uploaded in Konto.
    origem: text("origem"),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check("documento_fiscal_lado", sql`${t.lado} in ('entrada', 'saida')`),
    check(
      "documento_fiscal_origem",
      sql`${t.origem} in ('bling', 'omie', 'totvs', 'sap')`,
    ),
    check(
      "documento_fiscal_retencao_iss",
      sql`${t.retencaoIss} in ('nao', 'tomador', 'intermediario')`,
    ),
    unique("documento_fiscal_chave_uq").on(t.organizationId, t.chave),
    unique("documento_fiscal_org_id_uq").on(t.organizationId, t.id),
    index("documento_fiscal_org_emissao_idx").on(t.organizationId, t.emissao),
    tenantPolicy(),
  ],
).enableRLS();

export const documentoItem = pgTable(
  "documento_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    documentoId: uuid("documento_id").notNull(),
    n: integer("n").notNull(),
    descricao: text("descricao").notNull(),
    ncm: text("ncm").notNull(),
    cfop: text("cfop").notNull(),
    cst: text("cst").notNull(),
    origem: text("origem").notNull().default("0"),
    codigo: text("codigo").notNull().default(""), // cProd
    unidade: text("unidade").notNull().default(""), // uCom
    quantidade: text("quantidade").notNull().default("0"), // qCom, as in the XML
    aliqIcms: integer("aliq_icms").notNull().default(0), // pICMS, hundredths of %
    valor: centavos("valor"),
    // indTot: false when vProd stays out of the note's products total.
    incluiTotal: boolean("inclui_total").notNull().default(true),
    // Set by the accountant (fiscal.reclassificar); null = from the XML/CFOP.
    classe: text("classe"),
    incluiTotalAjuste: boolean("inclui_total_ajuste"),
    baseIcms: centavos("base_icms"),
    icms: centavos("icms"),
    baseIcmsSt: centavos("base_icms_st"),
    icmsSt: centavos("icms_st"),
    ipi: centavos("ipi"),
    pis: centavos("pis"),
    cofins: centavos("cofins"),
    // IBS/CBS (LC 214/2025, NT 2025.002 group IBSCBS).
    ibsCbsBase: centavos("ibs_cbs_base"),
    pIbsUf: aliquota("p_ibs_uf"),
    pIbsMun: aliquota("p_ibs_mun"),
    pCbs: aliquota("p_cbs"),
    ibs: centavos("ibs"),
    cbs: centavos("cbs"),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.documentoId],
      foreignColumns: [documentoFiscal.organizationId, documentoFiscal.id],
      name: "documento_item_documento_fk",
    }).onDelete("cascade"),
    index("documento_item_documento_idx").on(t.documentoId),
    check(
      "documento_item_classe",
      sql`${t.classe} in ('credito', 'devolucao', 'receita', 'outro')`,
    ),
    tenantPolicy(),
  ],
).enableRLS();

/**
 * Tax due for a month, launched as a título a pagar. One per tax and month
 * (ISS: per município too; '' for the others); cancelling the título lets it
 * be launched again.
 */
export const guiaFiscal = pgTable(
  "guia_fiscal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    competencia: text("competencia").notNull(), // YYYY-MM
    tributo: text("tributo").notNull(),
    municipio: text("municipio").notNull().default(""),
    tituloId: uuid("titulo_id")
      .notNull()
      .references(() => titulo.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique("guia_fiscal_uq").on(
      t.organizationId,
      t.competencia,
      t.tributo,
      t.municipio,
    ),
    tenantPolicy(),
  ],
).enableRLS();

/**
 * Simples Nacional and MEI setup for the DAS (one row per company): anexo of
 * the revenue on the notes, Fator R, and the figures informed by hand.
 */
export const configSimples = pgTable(
  "config_simples",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    anexo: integer("anexo").notNull().default(1),
    anexoServico: integer("anexo_servico"),
    fatorR: boolean("fator_r").notNull().default(false),
    folha12: bigint("folha12", { mode: "number" }),
    rbt12Ajuste: centavos("rbt12_ajuste"),
    // YYYY-MM that folha12 and rbt12Ajuste refer to (valid there and the next).
    referencia: text("referencia"),
    atividadeMei: text("atividade_mei").notNull().default("comercio"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check("config_simples_anexo", sql`${t.anexo} between 1 and 5`),
    check(
      "config_simples_anexo_servico",
      sql`${t.anexoServico} between 1 and 5`,
    ),
    check(
      "config_simples_valores",
      sql`${t.folha12} >= 0 and ${t.rbt12Ajuste} >= 0`,
    ),
    check(
      "config_simples_atividade_mei",
      sql`${t.atividadeMei} in ('comercio', 'servico', 'ambos')`,
    ),
    tenantPolicy(),
  ],
).enableRLS();
