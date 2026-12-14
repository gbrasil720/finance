import { conta } from "@gestor-financeiro/db/schema/cadastros";
import { orcamento } from "@gestor-financeiro/db/schema/orcamento";
import { titulo } from "@gestor-financeiro/db/schema/pagar";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { can, exige, orgProcedure } from "../../index";
import { log, referencia } from "../helpers";
import { brutoSql, naoEGuia } from "../pagar/retencoes";

// Leitura: qualquer membro. Escrita: admin e financeiro.
const editar = can({ cadastro: ["editar"] }).use(exige("orcamento"));

const LIMITE = 1_000_000_000_000; // R$ 10 bilhões em centavos
const ano = z.number().int().min(2000).max(2100);
/** undefined = every centre added up (read only); null = general budget. */
const centro = z.uuid().nullable();

const noCentro = (c: string | null | undefined) =>
  c === undefined
    ? undefined
    : c === null
      ? isNull(orcamento.centroCustoId)
      : eq(orcamento.centroCustoId, c);

/**
 * Realised per plan account and month: non-cancelled títulos by competência
 * (due date when there is none), the same basis as the DRE. Payables and
 * receivables both count as positive amounts on their own accounts, at the
 * gross amount, without withholding guides (see relatorios/totais).
 */
function realizado(tx: Tx, a: number, c: string | null | undefined) {
  const mes = sql<number>`extract(month from coalesce(${titulo.competencia}, ${titulo.vencimento}))::int`;
  return tx
    .select({
      contaId: sql<string>`${titulo.contaId}`,
      mes,
      valor: sql<number>`sum(${brutoSql})::bigint`.mapWith(Number),
    })
    .from(titulo)
    .where(
      and(
        isNull(titulo.canceladoEm),
        naoEGuia,
        isNotNull(titulo.contaId),
        sql`extract(year from coalesce(${titulo.competencia}, ${titulo.vencimento})) = ${a}`,
        c === undefined
          ? undefined
          : c === null
            ? isNull(titulo.centroCustoId)
            : eq(titulo.centroCustoId, c),
      ),
    )
    .groupBy(titulo.contaId, sql`2`);
}

const contaInvalida = "Conta ou centro de custo não encontrado";

export const orcamentoModule = {
  /** Budget and realised for one year, per plan account and month. */
  listar: orgProcedure
    .use(exige("orcamento"))
    .input(z.object({ ano, centroCustoId: centro.optional() }))
    .handler(async ({ context: { tx }, input }) => {
      const c = input.centroCustoId;
      // Sequential: the tenant transaction is one connection.
      const contas = await tx
        .select({
          id: conta.id,
          codigo: conta.codigo,
          nome: conta.nome,
          ativo: conta.ativo,
        })
        .from(conta)
        .orderBy(sql`string_to_array(${conta.codigo}, '.')::int[]`);
      const linhas = await tx
        .select({
          contaId: orcamento.contaId,
          mes: orcamento.mes,
          valor: sql<number>`sum(${orcamento.valor})::bigint`.mapWith(Number),
        })
        .from(orcamento)
        .where(and(eq(orcamento.ano, input.ano), noCentro(c)))
        .groupBy(orcamento.contaId, orcamento.mes);
      const real = await realizado(tx, input.ano, c);
      return { contas, orcado: linhas, realizado: real };
    }),

  /** Sets monthly targets; a zero target removes the month's row. */
  definir: editar
    .input(
      z.object({
        ano,
        centroCustoId: centro,
        itens: z
          .array(
            z.object({
              contaId: z.uuid(),
              mes: z.number().int().min(1).max(12),
              valor: z.number().int().min(0).max(LIMITE),
            }),
          )
          .min(1)
          .max(12 * 1000),
      }),
    )
    .handler(async ({ context, input }) => {
      const { tx, organizationId } = context;
      const { ano: a, centroCustoId } = input;
      for (const item of input.itens) {
        const slot = and(
          eq(orcamento.ano, a),
          eq(orcamento.mes, item.mes),
          eq(orcamento.contaId, item.contaId),
          noCentro(centroCustoId),
        );
        if (!item.valor) {
          await tx.delete(orcamento).where(slot);
          continue;
        }
        await referencia(
          tx
            .insert(orcamento)
            .values({
              organizationId,
              ano: a,
              mes: item.mes,
              contaId: item.contaId,
              centroCustoId,
              valor: item.valor,
              userId: context.session.user.id,
            })
            .onConflictDoUpdate({
              target: [
                orcamento.organizationId,
                orcamento.ano,
                orcamento.mes,
                orcamento.contaId,
                orcamento.centroCustoId,
              ],
              set: {
                valor: item.valor,
                userId: context.session.user.id,
                updatedAt: sql`now()`,
              },
            }),
          contaInvalida,
        );
      }
      await log(context, "definir", "orcamento", String(a), {
        centroCustoId,
        itens: input.itens.length,
      });
      return { itens: input.itens.length };
    }),

  /**
   * Replaces a year's budget (for one centre or the general budget) with the
   * previous year's budget or realised, adjusted by a percentage.
   */
  copiar: editar
    .input(
      z.object({
        ano,
        centroCustoId: centro,
        fonte: z.enum(["orcado", "realizado"]),
        ajustePct: z.number().min(-100).max(1000).default(0),
      }),
    )
    .handler(async ({ context, input }) => {
      const { tx, organizationId } = context;
      const { ano: a, centroCustoId, fonte } = input;
      const origem =
        fonte === "realizado"
          ? await realizado(tx, a - 1, centroCustoId)
          : await tx
              .select({
                contaId: orcamento.contaId,
                mes: orcamento.mes,
                valor: orcamento.valor,
              })
              .from(orcamento)
              .where(and(eq(orcamento.ano, a - 1), noCentro(centroCustoId)));
      const fator = 1 + input.ajustePct / 100;
      const novas = origem
        .map((o) => ({
          organizationId,
          ano: a,
          mes: o.mes,
          contaId: o.contaId,
          centroCustoId,
          valor: Math.min(LIMITE, Math.round(o.valor * fator)),
          userId: context.session.user.id,
        }))
        .filter((o) => o.valor > 0);
      await tx
        .delete(orcamento)
        .where(and(eq(orcamento.ano, a), noCentro(centroCustoId)));
      if (novas.length)
        await referencia(tx.insert(orcamento).values(novas), contaInvalida);
      await log(context, "copiar", "orcamento", String(a), {
        centroCustoId,
        fonte,
        ajustePct: input.ajustePct,
        linhas: novas.length,
      });
      return { linhas: novas.length };
    }),
};
