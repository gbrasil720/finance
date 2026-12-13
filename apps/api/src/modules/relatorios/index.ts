import { titulo } from "@gestor-financeiro/db/schema/pagar";
import { and, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { can } from "../../index";

const ver = can({ relatorio: ["ver"] });
const mes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const indice = (m: string) => {
  const [a, b] = m.split("-").map(Number);
  return (a as number) * 12 + (b as number);
};

export const relatoriosModule = {
  /**
   * Accrual totals per plan account, cost centre and month ('YYYY-MM'):
   * non-cancelled títulos by competência (due date when there is none),
   * receivables positive and payables negative. Plan and centre names come
   * from cadastros; the DRE itself is built client-side (@gestor-financeiro/auth/dre).
   */
  competencia: ver
    .input(
      z
        .object({ de: mes, ate: mes })
        .refine(
          ({ de, ate }) => indice(ate) - indice(de) >= 0,
          "Período inválido",
        )
        .refine(
          ({ de, ate }) => indice(ate) - indice(de) < 36,
          "Máximo de 36 meses",
        ),
    )
    .handler(async ({ context: { tx }, input }) => {
      const data = sql`coalesce(${titulo.competencia}, ${titulo.vencimento})`;
      const ym = sql<string>`to_char(${data}, 'YYYY-MM')`;
      return tx
        .select({
          contaId: titulo.contaId,
          centroCustoId: titulo.centroCustoId,
          mes: ym,
          valor:
            sql<number>`sum(case when ${titulo.natureza} = 'receber' then ${titulo.valor} else -${titulo.valor} end)::bigint`.mapWith(
              Number,
            ),
        })
        .from(titulo)
        .where(
          and(
            isNull(titulo.canceladoEm),
            sql`${data} >= ${`${input.de}-01`}::date`,
            sql`${data} < (${`${input.ate}-01`}::date + interval '1 month')`,
          ),
        )
        .groupBy(titulo.contaId, titulo.centroCustoId, sql`3`);
    }),
};
