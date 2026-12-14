import { titulo } from "@gestor-financeiro/db/schema/pagar";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { and, isNull, sql } from "drizzle-orm";
import { brutoSql, naoEGuia } from "../pagar/retencoes";

/**
 * Accrual totals per plan account, cost centre and month ('YYYY-MM'):
 * non-cancelled títulos by competência (due date when there is none),
 * receivables positive and payables negative. Títulos count at their gross
 * amount (withholdings included) and withholding guides are left out: on a
 * sale the tax a client withheld is still revenue (it becomes a credit
 * against the company's own tax), on a purchase the guide is part of the
 * service's cost.
 */
export function totais(tx: Tx, de: string, ate: string) {
  const data = sql`coalesce(${titulo.competencia}, ${titulo.vencimento})`;
  return tx
    .select({
      contaId: titulo.contaId,
      centroCustoId: titulo.centroCustoId,
      mes: sql<string>`to_char(${data}, 'YYYY-MM')`,
      valor:
        sql<number>`sum(case when ${titulo.natureza} = 'receber' then ${brutoSql} else -${brutoSql} end)::bigint`.mapWith(
          Number,
        ),
    })
    .from(titulo)
    .where(
      and(
        isNull(titulo.canceladoEm),
        naoEGuia,
        sql`${data} >= ${`${de}-01`}::date`,
        sql`${data} < (${`${ate}-01`}::date + interval '1 month')`,
      ),
    )
    .groupBy(titulo.contaId, titulo.centroCustoId, sql`3`);
}
