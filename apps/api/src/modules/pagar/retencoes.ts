import {
  calcularRetencoes,
  contaDoPagamento,
  guiaRetencao,
  nomesRetencao,
  type RetencaoInput,
  type TributoRetencao,
  tributosRetencao,
  vencimentoRetencao,
} from "@gestor-financeiro/auth/retencoes";
import { retencao, titulo } from "@gestor-financeiro/db/schema/pagar";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import { eq, inArray, or } from "drizzle-orm";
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

/** Gross amount split into withholdings and net, as a readable 400 on error. */
export function calcular(bruto: number, itens: RetencaoInput[]) {
  try {
    return calcularRetencoes(bruto, itens);
  } catch (e) {
    throw new ORPCError("BAD_REQUEST", { message: (e as Error).message });
  }
}

/** IRRF/CSRF count from the payment, INSS/ISS from the service month. */
const dataDe = (t: Titulo, tributo: TributoRetencao) =>
  contaDoPagamento(tributo)
    ? (t.pagoEm ?? t.vencimento)
    : (t.competencia ?? t.vencimento);

/**
 * Records the withholdings of `origem`. On a conta a pagar each one withheld
 * becomes a título a pagar (its guide) due on the legal date, in the same
 * category and cost centre, so the expense still adds up to the gross amount.
 */
export async function gravarRetencoes(
  context: {
    tx: Tx;
    organizationId: string;
    session: { user: { id: string } };
  },
  origem: Titulo,
  calc: ReturnType<typeof calcularRetencoes>,
  limite: number | null,
) {
  for (const r of calc.retencoes) {
    let guiaId: string | null = null;
    if (origem.natureza === "pagar" && r.valor > 0) {
      const [g] = await context.tx
        .insert(titulo)
        .values({
          organizationId: context.organizationId,
          natureza: "pagar",
          descricao:
            `${nomesRetencao[r.tributo]} retido: ${origem.descricao}`.slice(
              0,
              200,
            ),
          valor: r.valor,
          vencimento: vencimentoRetencao(r.tributo, dataDe(origem, r.tributo)),
          competencia: origem.competencia ?? origem.vencimento,
          contaId: origem.contaId,
          centroCustoId: origem.centroCustoId,
          documento: guiaRetencao[r.tributo],
          requerAprovacao: limite !== null && r.valor >= limite,
          userId: context.session.user.id,
        })
        .returning({ id: titulo.id });
      guiaId = g?.id ?? null;
    }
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

/** Moves open guides to the due date of the título's current dates. */
export async function reprogramarGuias(tx: Tx, origem: Titulo) {
  const rows = await guiasDe(tx, origem.id);
  for (const { retencao: r, guia } of rows) {
    if (!guia || guia.pagoEm || guia.canceladoEm) continue;
    const vencimento = vencimentoRetencao(
      r.tributo as TributoRetencao,
      dataDe(origem, r.tributo as TributoRetencao),
    );
    if (vencimento !== guia.vencimento)
      await tx.update(titulo).set({ vencimento }).where(eq(titulo.id, guia.id));
  }
}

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
  const origem = titulo;
  const rows = await tx
    .select({
      tituloId: retencao.tituloId,
      tributo: retencao.tributo,
      aliquota: retencao.aliquota,
      base: retencao.base,
      valor: retencao.valor,
      guiaId: retencao.guiaId,
      origemDescricao: origem.descricao,
    })
    .from(retencao)
    .innerJoin(origem, eq(origem.id, retencao.tituloId))
    .where(or(inArray(retencao.tituloId, ids), inArray(retencao.guiaId, ids)));
  const guiaIds = rows.flatMap((r) => (r.guiaId ? [r.guiaId] : []));
  const guias = guiaIds.length
    ? await tx
        .select({
          id: titulo.id,
          valor: titulo.valor,
          vencimento: titulo.vencimento,
          pagoEm: titulo.pagoEm,
          canceladoEm: titulo.canceladoEm,
        })
        .from(titulo)
        .where(inArray(titulo.id, guiaIds))
    : [];
  for (const r of rows) {
    const { origemDescricao, guiaId, tituloId, ...resto } = r;
    const lista = porTitulo.get(tituloId) ?? [];
    lista.push({
      ...resto,
      tributo: r.tributo as TributoRetencao,
      dispensada: r.valor === 0,
      guia: guias.find((g) => g.id === guiaId) ?? null,
    });
    porTitulo.set(tituloId, lista);
    if (guiaId)
      origens.set(guiaId, {
        id: tituloId,
        descricao: origemDescricao,
        tributo: r.tributo,
      });
  }
  return { porTitulo, origens };
}

type Linha = {
  tributo: TributoRetencao;
  aliquota: number;
  base: number;
  valor: number;
  dispensada: boolean;
  guia: {
    id: string;
    valor: number;
    vencimento: string;
    pagoEm: string | null;
    canceladoEm: Date | null;
  } | null;
};
