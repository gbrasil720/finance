import { darfIrrf } from "@gestor-financeiro/auth/natureza-rendimento";
import {
  calcularRetencoes,
  contaDoPagamento,
  documentoGuia,
  nomesRetencao,
  precisaAcumular,
  type RetencaoInput,
  type TributoRetencao,
  tributoDaGuia,
  tributosRetencao,
  vencimentoRetencao,
} from "@gestor-financeiro/auth/retencoes";
import { pessoa } from "@gestor-financeiro/db/schema/cadastros";
import { retencao, titulo } from "@gestor-financeiro/db/schema/pagar";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import { eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

export const retencoesInput = z
  .array(
    z.object({
      tributo: z.enum(tributosRetencao),
      // Hundredths of a percent: 150 = 1,50%.
      aliquota: z
        .number()
        .int("Alíquota inválida")
        .positive("Informe a alíquota")
        .max(2000, "Alíquota acima de 20%"),
      base: z.number().int().positive().optional(),
    }),
  )
  .max(tributosRetencao.length);

type Titulo = typeof titulo.$inferSelect;

/**
 * Whether the IRRF of a conta a pagar follows the PF table: the supplier
 * has a CPF. On a conta a receber the beneficiary is the company itself.
 */
export async function pagaPf(
  tx: Tx,
  natureza: "pagar" | "receber",
  pessoaId: string | null | undefined,
) {
  if (natureza !== "pagar" || !pessoaId) return false;
  const [p] = await tx
    .select({ documento: pessoa.documento })
    .from(pessoa)
    .where(eq(pessoa.id, pessoaId));
  return p?.documento?.length === 11;
}

/** Gross amount split into withholdings and net, as a readable 400 on error. */
export function calcular(
  bruto: number,
  itens: RetencaoInput[],
  opcoes?: { pf?: boolean },
) {
  try {
    return calcularRetencoes(bruto, itens, opcoes);
  } catch (e) {
    throw new ORPCError("BAD_REQUEST", { message: (e as Error).message });
  }
}

/** IRRF/CSRF count from the payment, INSS/ISS from the service month. */
const dataDe = (t: Titulo, tributo: TributoRetencao) =>
  contaDoPagamento(tributo)
    ? (t.pagoEm ?? t.vencimento)
    : (t.competencia ?? t.vencimento);

type Contexto = {
  tx: Tx;
  organizationId: string;
  session: { user: { id: string } };
};

/**
 * Only a conta a pagar launches guides, and IRRF under R$ 10 waits for the
 * next DARF of its code instead of getting one of its own.
 */
const precisaGuia = (origem: Titulo, r: { tributo: string; valor: number }) =>
  origem.natureza === "pagar" &&
  r.valor > 0 &&
  !precisaAcumular(r.tributo as TributoRetencao, r.valor);

/**
 * Fields a guide copies from its origin, so it follows every edit. The IRRF
 * DARF takes the código de receita of the natureza do rendimento (`pf`: the
 * supplier has a CPF, for the default when there is none).
 */
const daOrigem = (origem: Titulo, tributo: TributoRetencao, pf: boolean) => ({
  documento: documentoGuia(tributo, darfIrrf(origem.naturezaRendimento, pf)),
  descricao: `${nomesRetencao[tributo]} retido: ${origem.descricao}`.slice(
    0,
    200,
  ),
  vencimento: vencimentoRetencao(tributo, dataDe(origem, tributo)),
  competencia: origem.competencia ?? origem.vencimento,
  contaId: origem.contaId,
  centroCustoId: origem.centroCustoId,
});

async function novaGuia(
  context: Contexto,
  origem: Titulo,
  tributo: TributoRetencao,
  valor: number,
  limite: number | null,
  pf: boolean,
) {
  const [g] = await context.tx
    .insert(titulo)
    .values({
      ...daOrigem(origem, tributo, pf),
      organizationId: context.organizationId,
      natureza: "pagar",
      origemId: origem.id,
      valor,
      requerAprovacao: limite !== null && valor >= limite,
      userId: context.session.user.id,
    })
    .returning({ id: titulo.id });
  return g?.id ?? null;
}

/**
 * Records the withholdings of `origem`. On a conta a pagar each one withheld
 * becomes a título a pagar (its guide) due on the legal date, in the same
 * category and cost centre, so the expense still adds up to the gross amount.
 */
export async function gravarRetencoes(
  context: Contexto,
  origem: Titulo,
  calc: ReturnType<typeof calcularRetencoes>,
  limite: number | null,
) {
  const pf = await pagaPf(context.tx, origem.natureza, origem.pessoaId);
  for (const r of calc.retencoes) {
    const guiaId = precisaGuia(origem, r)
      ? await novaGuia(context, origem, r.tributo, r.valor, limite, pf)
      : null;
    await context.tx.insert(retencao).values({
      organizationId: context.organizationId,
      tituloId: origem.id,
      tributo: r.tributo,
      aliquota: r.aliquota,
      base: r.base,
      valor: r.valor,
      guiaId,
    });
  }
}

/** Guides are changed through their origin, never on their own. */
export function exigirNaoGuia(t: Titulo) {
  if (t.origemId)
    throw new ORPCError("BAD_REQUEST", {
      message: `"${t.descricao}" é guia de retenção: edite pela conta de origem`,
    });
}

/** Whether the título carries withholdings (as their origin). */
export async function temRetencao(tx: Tx, tituloId: string) {
  const [r] = await tx
    .select({ id: retencao.id })
    .from(retencao)
    .where(eq(retencao.tituloId, tituloId))
    .limit(1);
  return !!r;
}

/** The withholdings of `tituloId`, with their guides locked for update. */
async function guiasDe(tx: Tx, tituloId: string) {
  const rows = await tx
    .select()
    .from(retencao)
    .where(eq(retencao.tituloId, tituloId))
    .for("update");
  const ids = rows.flatMap((r) => (r.guiaId ? [r.guiaId] : []));
  const guias = ids.length
    ? await tx
        .select()
        .from(titulo)
        .where(inArray(titulo.id, ids))
        .for("update")
    : [];
  return rows.map((r) => ({
    retencao: r,
    guia: guias.find((g) => g.id === r.guiaId) ?? null,
  }));
}

/**
 * Cancels the open guides of `origem` and, unless it is being cancelled
 * itself (`manter`), removes its withholdings. A guide already paid blocks
 * it: reverse that payment first.
 */
export async function limparRetencoes(tx: Tx, origem: Titulo, manter = false) {
  const rows = await guiasDe(tx, origem.id);
  if (rows.some((r) => r.guia?.pagoEm)) {
    throw new ORPCError("BAD_REQUEST", {
      message: `"${origem.descricao}" tem guia de retenção paga: estorne a guia antes`,
    });
  }
  const abertas = rows
    .map((r) => r.guia)
    .filter((g): g is Titulo => !!g && !g.canceladoEm)
    .map((g) => g.id);
  if (abertas.length) {
    await tx
      .update(titulo)
      .set({ canceladoEm: new Date() })
      .where(inArray(titulo.id, abertas));
  }
  if (!manter)
    await tx.delete(retencao).where(eq(retencao.tituloId, origem.id));
}

/** Same withholdings as already recorded (an edit that kept them). */
export async function iguais(
  tx: Tx,
  origem: Titulo,
  calc: ReturnType<typeof calcularRetencoes>,
) {
  const atuais = await tx
    .select()
    .from(retencao)
    .where(eq(retencao.tituloId, origem.id));
  const chave = (
    r: Pick<
      typeof retencao.$inferSelect,
      "tributo" | "aliquota" | "base" | "valor"
    >,
  ) => `${r.tributo}:${r.aliquota}:${r.base}:${r.valor}`;
  const a = atuais.map(chave).sort().join();
  return a === calc.retencoes.map(chave).sort().join();
}

/**
 * Brings the open guides of `origem` in line with it: due date (from the
 * payment, once known), category, cost centre and competência. A guide that
 * is missing or was cancelled is launched again; a paid one is left alone.
 */
export async function sincronizarGuias(
  context: Contexto,
  origem: Titulo,
  limite: number | null,
) {
  const rows = await guiasDe(context.tx, origem.id);
  const pf = await pagaPf(context.tx, origem.natureza, origem.pessoaId);
  for (const { retencao: r, guia } of rows) {
    if (!precisaGuia(origem, r) || guia?.pagoEm) continue;
    const tributo = r.tributo as TributoRetencao;
    if (!guia || guia.canceladoEm) {
      const guiaId = await novaGuia(
        context,
        origem,
        tributo,
        r.valor,
        limite,
        pf,
      );
      await context.tx
        .update(retencao)
        .set({ guiaId })
        .where(eq(retencao.id, r.id));
      continue;
    }
    const campos = daOrigem(origem, tributo, pf);
    if (
      (Object.keys(campos) as (keyof typeof campos)[]).some(
        (k) => campos[k] !== guia[k],
      )
    )
      await context.tx.update(titulo).set(campos).where(eq(titulo.id, guia.id));
  }
}

/** Gross amount of a título: what it settles plus the taxes withheld on it. */
export const brutoSql = sql`(${titulo.valor} + coalesce((select sum(r.valor) from retencao r where r.titulo_id = ${titulo.id}), 0))`;

/**
 * Guides of withholdings are part of their origin's gross amount: reports
 * that use brutoSql leave them out so the tax is not counted twice.
 */
export const naoEGuia = sql`${titulo.origemId} is null`;

/**
 * For a page of títulos: the withholdings of each one (with its guide) and,
 * for guides, the título they came from.
 */
export async function retencoesDos(tx: Tx, ids: string[]) {
  const porTitulo = new Map<string, Linha[]>();
  const origens = new Map<
    string,
    { id: string; descricao: string; tributo: string }
  >();
  if (!ids.length) return { porTitulo, origens };
  const rows = await tx
    .select({
      tituloId: retencao.tituloId,
      tributo: retencao.tributo,
      aliquota: retencao.aliquota,
      base: retencao.base,
      valor: retencao.valor,
      guiaId: retencao.guiaId,
    })
    .from(retencao)
    .where(inArray(retencao.tituloId, ids));
  // IRRF código de receita of each origin: IRRF under R$ 10 waits for the
  // next DARF of that same code, never another one.
  const origensIrrf = new Map(
    (rows.length
      ? await tx
          .select({
            id: titulo.id,
            natureza: titulo.natureza,
            naturezaRendimento: titulo.naturezaRendimento,
            documento: pessoa.documento,
          })
          .from(titulo)
          .leftJoin(pessoa, eq(pessoa.id, titulo.pessoaId))
          .where(inArray(titulo.id, [...new Set(rows.map((r) => r.tituloId))]))
      : []
    ).map((t) => [
      t.id,
      darfIrrf(
        t.naturezaRendimento,
        t.natureza === "pagar" && t.documento?.length === 11,
      ),
    ]),
  );
  // Guides in the page, cancelled ones included, and where they came from.
  const origem = alias(titulo, "origem");
  const filhas = await tx
    .select({
      id: titulo.id,
      documento: titulo.documento,
      origemId: origem.id,
      descricao: origem.descricao,
    })
    .from(titulo)
    .innerJoin(origem, eq(origem.id, titulo.origemId))
    .where(inArray(titulo.id, ids));
  for (const f of filhas)
    origens.set(f.id, {
      id: f.origemId,
      descricao: f.descricao,
      tributo: tributoDaGuia(f.documento) ?? "",
    });
  const guiaIds = rows.flatMap((r) => (r.guiaId ? [r.guiaId] : []));
  const guias = guiaIds.length
    ? await tx
        .select({
          id: titulo.id,
          valor: titulo.valor,
          vencimento: titulo.vencimento,
          documento: titulo.documento,
          pagoEm: titulo.pagoEm,
          canceladoEm: titulo.canceladoEm,
        })
        .from(titulo)
        .where(inArray(titulo.id, guiaIds))
    : [];
  for (const r of rows) {
    const { guiaId, tituloId, ...resto } = r;
    const lista = porTitulo.get(tituloId) ?? [];
    lista.push({
      ...resto,
      tributo: r.tributo as TributoRetencao,
      dispensada: r.valor === 0,
      acumular: precisaAcumular(r.tributo as TributoRetencao, r.valor),
      darf: r.tributo === "irrf" ? (origensIrrf.get(tituloId) ?? null) : null,
      guia: guias.find((g) => g.id === guiaId) ?? null,
    });
    porTitulo.set(tituloId, lista);
  }
  return { porTitulo, origens };
}

type Linha = {
  tributo: TributoRetencao;
  aliquota: number;
  base: number;
  valor: number;
  dispensada: boolean;
  acumular: boolean;
  darf: string | null; // IRRF código de receita
  guia: {
    id: string;
    valor: number;
    vencimento: string;
    documento: string | null;
    pagoEm: string | null;
    canceladoEm: Date | null;
  } | null;
};
