import crypto from "node:crypto";
import { planoDaEmpresa } from "@gestor-financeiro/auth/plano-empresa";
import type { Situacao } from "@gestor-financeiro/auth/planos";
import { db } from "@gestor-financeiro/db";
import { organization } from "@gestor-financeiro/db/schema/auth";
import {
  centroCusto,
  conta,
  pessoa,
} from "@gestor-financeiro/db/schema/cadastros";
import {
  chaveApi,
  integracaoLog,
  limiteApi,
} from "@gestor-financeiro/db/schema/integracao";
import { titulo } from "@gestor-financeiro/db/schema/pagar";
import { recordAudit, type Tx, withTenant } from "@gestor-financeiro/db/tenant";
import { ORPCError, os } from "@orpc/server";
import { and, asc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { erroPublico } from "../../index";
import { pessoaInput } from "../cadastros";
import { unico } from "../helpers";
import { exigirAberta, limiteAprovacao } from "../pagar";
import { retencoesDos, temRetencao } from "../pagar/retencoes";

export const hashChave = (chave: string) =>
  crypto.createHash("sha256").update(chave).digest("hex");

type Ctx = {
  tx: Tx;
  organizationId: string;
  chave: typeof chaveApi.$inferSelect;
  plano: Situacao;
};

export const LIMITE_POR_MINUTO = 300;

/**
 * Fixed one-minute window per key, counted in Postgres so every instance
 * shares it. The upsert is atomic (the conflicting row is locked), and the
 * key's single row is reset when the window turns: nothing to clean up.
 * `agora` is for tests; by default the database clock decides the window.
 */
export async function dentroDoLimite(chaveId: string, agora?: Date) {
  const janela = sql`date_trunc('minute', ${agora ?? sql`now()`}::timestamptz)`;
  const [r] = await db
    .insert(limiteApi)
    .values({ chaveId, janela, n: 1 })
    .onConflictDoUpdate({
      target: limiteApi.chaveId,
      set: {
        janela: sql`excluded.janela`,
        n: sql`case when ${limiteApi.janela} = excluded.janela then ${limiteApi.n} + 1 else 1 end`,
      },
    })
    .returning({ n: limiteApi.n });
  return (r?.n ?? 0) <= LIMITE_POR_MINUTO;
}

/**
 * Public REST API for ERPs, authenticated by a company API key
 * (Authorization: Bearer gf_...). Runs inside the key's company tenant.
 */
const api = os
  .$context<{ autorizacao?: string }>()
  .use(async ({ next }) => {
    try {
      return await next();
    } catch (e) {
      throw erroPublico(e);
    }
  })
  .use(async ({ context, next }) => {
    const token = context.autorizacao?.match(/^Bearer (gf_[\w-]+)$/)?.[1];
    const [achada] = token
      ? await db
          .select()
          .from(chaveApi)
          .where(
            and(
              eq(chaveApi.hash, hashChave(token)),
              isNull(chaveApi.revogadaEm),
            ),
          )
      : [];
    if (!achada) {
      throw new ORPCError("UNAUTHORIZED", { message: "Chave de API inválida" });
    }
    const chave = achada;
    if (!(await dentroDoLimite(chave.id))) {
      throw new ORPCError("TOO_MANY_REQUESTS", {
        status: 429,
        message: `Limite de ${LIMITE_POR_MINUTO} requisições por minuto por chave`,
      });
    }
    const plano = await planoDaEmpresa(chave.organizationId);
    if (!plano.recursos.includes("api")) {
      throw new ORPCError("FORBIDDEN", {
        message: `API fora do plano ${plano.nome}`,
      });
    }
    // ponytail: one write per request; batch it if traffic gets heavy.
    await db
      .update(chaveApi)
      .set({ usadaEm: new Date() })
      .where(eq(chaveApi.id, chave.id));
    const ctx = { organizationId: chave.organizationId, chave, plano };
    return withTenant(
      chave.organizationId,
      async (tx) => await next({ context: { ...ctx, tx } }),
    );
  });

const escrita = api.use(({ context, next }) => {
  if (context.plano.bloqueada) {
    throw new ORPCError("PAYMENT_REQUIRED", {
      status: 402,
      message: "Assinatura inativa: a empresa está em modo leitura",
    });
  }
  return next();
});

/**
 * Runs a write and records it in the sync log. A failure is logged in its own
 * transaction, since the request's transaction rolls back.
 */
async function registrar<T>(
  c: Ctx,
  operacao: string,
  externoId: string,
  fn: () => Promise<T>,
) {
  const linha = {
    organizationId: c.organizationId,
    chaveId: c.chave.id,
    operacao,
    externoId,
  };
  try {
    const r = await fn();
    await c.tx.insert(integracaoLog).values({ ...linha, ok: true });
    return r;
  } catch (e) {
    await withTenant(c.organizationId, (t) =>
      t.insert(integracaoLog).values({
        ...linha,
        ok: false,
        erro: e instanceof Error ? e.message.slice(0, 500) : String(e),
      }),
    );
    throw e;
  }
}

export const externoId = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\w.:-]+$/, "Use letras, números, ponto, hífen ou dois-pontos");
// What the ERP connectors write (omie:…, bling:…, totvs:…, sap:…, and
// protheus: kept for the same ERP). The public API neither creates nor
// changes these: a key could otherwise plant a título whose payments the
// connector would then send to the ERP, to an id the key chose.
const reservado = /^(omie|bling|totvs|protheus|sap):/i;
const externoIdPublico = externoId.refine(
  (v) => !reservado.test(v),
  "Prefixo reservado aos conectores de ERP: use outro externoId",
);
const dia = z.iso.date("Data inválida");

export const tituloInput = z.object({
  natureza: z.enum(["pagar", "receber"]),
  descricao: z.string().trim().min(1, "Informe a descrição").max(200),
  valor: z.number().int("Valor em centavos").positive().max(1_000_000_000_000),
  vencimento: dia,
  competencia: dia.optional(),
  pessoa: externoId.optional(),
  conta: z.string().trim().max(40).optional(),
  centroCusto: z.string().trim().max(200).optional(),
  documento: z.string().trim().max(60).optional(),
  observacao: z.string().trim().max(1000).optional(),
});

const statusTitulo = (t: typeof titulo.$inferSelect) =>
  t.canceladoEm ? "cancelado" : t.pagoEm ? "pago" : "aberto";

type Retencoes = Awaited<ReturnType<typeof retencoesDos>>;

/**
 * A título as the ERP sees it. valor is what is paid or received; with
 * withholdings, bruto adds them back and each one names its guide. A guide
 * carries origemId: it belongs to that título, not to the ERP.
 */
const saida = (t: typeof titulo.$inferSelect, ret?: Retencoes) => {
  const retencoes = (ret?.porTitulo.get(t.id) ?? []).map((r) => ({
    tipo: r.tributo,
    valor: r.valor,
    guiaId: r.guia?.id ?? null,
  }));
  return {
    id: t.id,
    externoId: t.externoId,
    natureza: t.natureza,
    descricao: t.descricao,
    valor: t.valor,
    bruto: t.valor + retencoes.reduce((s, r) => s + r.valor, 0),
    retencoes,
    origemId: ret?.origens.get(t.id)?.id ?? null,
    vencimento: t.vencimento,
    competencia: t.competencia,
    status: statusTitulo(t),
    pagoEm: t.pagoEm,
    atualizadoEm: t.atualizadoEm,
  };
};

const comRetencoes = "Título com retenções: edite no app";

/** Plan account, centre and person, by the ERP's own references. */
async function resolver(tx: Tx, input: z.infer<typeof tituloInput>) {
  const um = async <R>(q: Promise<R[]>, erro: string) => {
    const [r] = await q;
    if (!r) throw new ORPCError("UNPROCESSABLE_CONTENT", { message: erro });
    return r;
  };
  return {
    contaId: input.conta
      ? (
          await um(
            tx
              .select({ id: conta.id })
              .from(conta)
              .where(and(eq(conta.codigo, input.conta), eq(conta.ativo, true))),
            `Categoria ${input.conta} não está no plano de contas`,
          )
        ).id
      : null,
    centroCustoId: input.centroCusto
      ? (
          await um(
            tx
              .select({ id: centroCusto.id })
              .from(centroCusto)
              .where(
                and(
                  eq(centroCusto.nome, input.centroCusto),
                  eq(centroCusto.ativo, true),
                ),
              ),
            `Centro de custo "${input.centroCusto}" não encontrado`,
          )
        ).id
      : null,
    pessoaId: input.pessoa
      ? (
          await um(
            tx
              .select({ id: pessoa.id })
              .from(pessoa)
              .where(eq(pessoa.externoId, input.pessoa)),
            `Pessoa ${input.pessoa} não encontrada: envie antes PUT /pessoas/${input.pessoa}`,
          )
        ).id
      : null,
  };
}

type Escrita = { tx: Tx; organizationId: string; plano: Situacao };

const auditar = (
  c: Escrita,
  action: string,
  entityId: string,
  data: Record<string, unknown>,
) =>
  recordAudit(c.tx, {
    organizationId: c.organizationId,
    userId: null,
    action,
    entity: "titulo",
    entityId,
    data,
  });

/**
 * Creates or updates a cliente/fornecedor by the ERP's id. Shared by the
 * public API and the ERP connectors.
 */
export async function gravarPessoa(
  c: Escrita,
  ext: string,
  dados: z.infer<typeof pessoaInput>,
  /** The connector's ERP, or "api" for the public API. */
  origem: string,
) {
  // Same id, or the same CPF/CNPJ already registered by hand.
  const [atual] = await c.tx
    .select({
      id: pessoa.id,
      externoId: pessoa.externoId,
      origem: pessoa.origem,
    })
    .from(pessoa)
    .where(
      or(
        eq(pessoa.externoId, ext),
        dados.documento
          ? and(eq(pessoa.documento, dados.documento), isNull(pessoa.externoId))
          : undefined,
      ),
    )
    .orderBy(asc(pessoa.externoId))
    .limit(1);
  const valores = {
    ...dados,
    documento: dados.documento ?? null,
    email: dados.email ?? null,
    telefone: dados.telefone ?? null,
    externoId: ext,
    // Where the record was born: one typed or imported from a spreadsheet
    // and adopted by CPF/CNPJ keeps its origin. Only the ERP's own record
    // without one (written before the column existed) gets it.
    origem:
      !atual || (atual.externoId === ext && !atual.origem)
        ? origem
        : atual.origem,
  };
  const [row] = await unico(
    atual
      ? c.tx
          .update(pessoa)
          .set(valores)
          .where(eq(pessoa.id, atual.id))
          .returning()
      : c.tx
          .insert(pessoa)
          .values({ ...valores, organizationId: c.organizationId })
          .returning(),
    "Já existe outro cadastro com este CPF/CNPJ",
  );
  return { id: row?.id as string, externoId: ext };
}

/**
 * Creates or updates an open título by the ERP's id (idempotent). `origem`
 * goes to the audit trail: the API key or the connector. `parcial` (the ERP
 * connectors): an update only sets, and only compares, the fields the ERP
 * sent; what the company filled in Konto (category, cost centre, notes) stays.
 */
/** Fields whose change keeps the approval: they do not change the payment. */
const semReaprovar = new Set<string>(["descricao", "contaId", "centroCustoId"]);

export async function gravarTitulo(
  c: Escrita,
  input: z.infer<typeof tituloInput> & { externoId: string },
  origem: Record<string, unknown>,
  {
    parcial = false,
    importado,
    descricaoProvisoria = false,
    soPreencher = false,
  }: {
    parcial?: boolean;
    /**
     * Category and cost centre fill an existing título only while empty:
     * one picked in Konto is never replaced by the ERP's.
     */
    soPreencher?: boolean;
    /**
     * The ERP sent a placeholder (Bling's list has no history): it names a
     * new título, and leaves an existing one's description as it is now.
     */
    descricaoProvisoria?: boolean;
    /** The connector writing it and its ERP account: kept on the título. */
    importado?: { erp: string; conta: string };
  } = {},
) {
  const ref = await resolver(c.tx, input);
  const [atual] = await c.tx
    .select()
    .from(titulo)
    .where(eq(titulo.externoId, input.externoId))
    .for("update");
  // Same id in another account of the ERP (reconnected to another company
  // database): a different document, never written over this one.
  if (importado && atual?.erpConta && atual.erpConta !== importado.conta) {
    throw new ORPCError("CONFLICT", {
      message: "Título de outra conta do ERP conectada antes: mantido",
    });
  }
  const limite = input.natureza === "pagar" ? await limiteAprovacao(c) : null;
  const requerAprovacao = limite !== null && input.valor >= limite;
  const dados = {
    descricao: input.descricao,
    valor: input.valor,
    vencimento: input.vencimento,
    competencia: input.competencia ?? null,
    documento: input.documento ?? null,
    observacao: input.observacao ?? null,
    ...ref,
  };
  if (atual) {
    const enviados = {
      descricao: !descricaoProvisoria,
      valor: true,
      vencimento: true,
      competencia: input.competencia !== undefined,
      documento: input.documento !== undefined,
      observacao: input.observacao !== undefined,
      contaId: input.conta !== undefined && !(soPreencher && atual.contaId),
      centroCustoId:
        input.centroCusto !== undefined &&
        !(soPreencher && atual.centroCustoId),
      pessoaId: input.pessoa !== undefined,
    };
    const campos = (Object.keys(dados) as (keyof typeof dados)[]).filter(
      (k) => !parcial || enviados[k],
    );
    const novos = Object.fromEntries(campos.map((k) => [k, dados[k]]));
    if (atual.natureza !== input.natureza) {
      throw new ORPCError("CONFLICT", {
        message: "Não é possível trocar a natureza de um título",
      });
    }
    try {
      exigirAberta(atual);
    } catch (e) {
      throw new ORPCError("CONFLICT", { message: (e as Error).message });
    }
    // The ERP sends the gross amount and knows no guides.
    if (await temRetencao(c.tx, atual.id))
      throw new ORPCError("CONFLICT", { message: comRetencoes });
    const mudou = campos.filter((k) => dados[k] !== atual[k]);
    // A change that could swap what gets paid (amount, due date, supplier,
    // document) voids the approval; classification and the label do not:
    // a sync filling the category or Bling's real history keeps it.
    const reaprovar = mudou.some((k) => !semReaprovar.has(k));
    if (
      importado &&
      (atual.erpOrigem !== importado.erp || atual.erpConta !== importado.conta)
    ) {
      // Imported by this connector from now on (no approval involved).
      atual.erpOrigem = importado.erp;
      atual.erpConta = importado.conta;
      await c.tx
        .update(titulo)
        .set({ erpOrigem: importado.erp, erpConta: importado.conta })
        .where(eq(titulo.id, atual.id));
    }
    if (!mudou.length) return saida(atual);
    const [row] = await c.tx
      .update(titulo)
      .set(
        reaprovar
          ? { ...novos, requerAprovacao, aprovadoEm: null, aprovadoPor: null }
          : novos,
      )
      .where(eq(titulo.id, atual.id))
      .returning();
    await auditar(c, "editar", atual.id, {
      externoId: input.externoId,
      ...origem,
    });
    return saida(row as typeof titulo.$inferSelect);
  }
  const [row] = await c.tx
    .insert(titulo)
    .values({
      ...dados,
      organizationId: c.organizationId,
      natureza: input.natureza,
      externoId: input.externoId,
      erpOrigem: importado?.erp ?? null,
      erpConta: importado?.conta ?? null,
      requerAprovacao,
    })
    .returning();
  const t = row as typeof titulo.$inferSelect;
  await auditar(c, "criar", t.id, {
    externoId: input.externoId,
    valor: t.valor,
    ...origem,
  });
  return saida(t);
}

export const apiPublica = {
  empresa: api
    .route({
      method: "GET",
      path: "/empresa",
      summary: "Empresa da chave",
      description:
        "Nome, CNPJ, plano e se o acesso está bloqueado. `cnpj` vem null enquanto a empresa não informou o CNPJ (cadastro sem CNPJ, completado depois em Dados da empresa).",
    })
    .handler(async ({ context }) => {
      const [org] = await db
        .select({ nome: organization.name, cnpj: organization.cnpj })
        .from(organization)
        .where(eq(organization.id, context.organizationId));
      return {
        ...org,
        plano: context.plano.nome,
        bloqueada: context.plano.bloqueada,
      };
    }),

  pessoa: escrita
    .route({
      method: "PUT",
      path: "/pessoas/{externoId}",
      summary: "Cria ou atualiza cliente/fornecedor pelo id do ERP",
    })
    .input(z.object({ externoId: externoIdPublico }).and(pessoaInput))
    .handler(({ context, input: { externoId: ext, ...dados } }) =>
      registrar(context, "pessoa", ext, () =>
        gravarPessoa(context, ext, dados, "api"),
      ),
    ),

  titulo: escrita
    .route({
      method: "PUT",
      path: "/titulos/{externoId}",
      summary: "Cria ou atualiza conta a pagar/receber pelo id do ERP",
    })
    .input(z.object({ externoId: externoIdPublico }).and(tituloInput))
    .handler(({ context, input }) =>
      registrar(context, "titulo", input.externoId, () =>
        gravarTitulo(context, input, { chave: context.chave.nome }),
      ),
    ),

  cancelar: escrita
    .route({
      method: "DELETE",
      path: "/titulos/{externoId}",
      summary: "Cancela um título em aberto",
    })
    .input(z.object({ externoId: externoIdPublico }))
    .handler(({ context, input }) =>
      registrar(context, "cancelar", input.externoId, async () => {
        const [t] = await context.tx
          .select()
          .from(titulo)
          .where(eq(titulo.externoId, input.externoId))
          .for("update");
        if (!t)
          throw new ORPCError("NOT_FOUND", {
            message: "Título não encontrado",
          });
        if (t.canceladoEm) return saida(t);
        try {
          exigirAberta(t);
        } catch (e) {
          throw new ORPCError("CONFLICT", { message: (e as Error).message });
        }
        if (await temRetencao(context.tx, t.id))
          throw new ORPCError("CONFLICT", { message: comRetencoes });
        const [row] = await context.tx
          .update(titulo)
          .set({ canceladoEm: new Date() })
          .where(eq(titulo.id, t.id))
          .returning();
        await auditar(context, "cancelar", t.id, {
          externoId: input.externoId,
          chave: context.chave.nome,
        });
        return saida(row as typeof titulo.$inferSelect);
      }),
    ),

  titulos: api
    .route({
      method: "GET",
      path: "/titulos",
      summary:
        "Títulos alterados desde um cursor (baixas, estornos, cancelamentos)",
    })
    .input(
      z.object({
        // Opaque cursor from the previous page ("proximo"); omit to start.
        apos: z
          .string()
          .regex(/^[\d\-T:.]+Z_[0-9a-f-]{36}$/, "Cursor inválido")
          .optional(),
        limite: z.coerce.number().int().min(1).max(500).default(100),
      }),
    )
    .handler(({ context, input }) =>
      titulosDesde(context.tx, input.apos, input.limite),
    ),
};

/**
 * Títulos changed after the cursor, oldest first, and the next cursor. Shared
 * by GET /titulos and the outbound webhooks.
 */
export async function titulosDesde(
  tx: Tx,
  apos: string | null | undefined,
  limite: number,
) {
  const [data, id] = apos?.split("_") ?? [];
  const desde = data ? new Date(data) : null;
  if (desde && (Number.isNaN(desde.getTime()) || !id)) {
    throw new ORPCError("BAD_REQUEST", { message: "Cursor inválido" });
  }
  // Changes made in the same instant are ordered by id, so no page skips one.
  // Writers hold this lock shared until they commit (trigger titulo_carimbo,
  // migration 0025): taking it exclusively waits for them, so no change older
  // than the cutoff can still appear.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('titulos:' || current_setting('app.org_id')))`,
  );
  const [corte] = (
    await tx.execute<{ ms: string }>(
      sql`select floor(extract(epoch from clock_timestamp()) * 1000)::bigint::text as ms`,
    )
  ).rows;
  const ate = new Date(Number(corte?.ms ?? Date.now()));
  const rows = await tx
    .select()
    .from(titulo)
    .where(
      and(
        lt(titulo.atualizadoEm, ate),
        desde && id
          ? or(
              gt(titulo.atualizadoEm, desde),
              and(eq(titulo.atualizadoEm, desde), gt(titulo.id, id)),
            )
          : undefined,
      ),
    )
    .orderBy(asc(titulo.atualizadoEm), asc(titulo.id))
    .limit(limite);
  const ultimo = rows.at(-1);
  const ret = await retencoesDos(
    tx,
    rows.map((r) => r.id),
  );
  return {
    itens: rows.map((t) => saida(t, ret)),
    proximo: ultimo
      ? `${ultimo.atualizadoEm.toISOString()}_${ultimo.id}`
      : (apos ?? null),
  };
}
