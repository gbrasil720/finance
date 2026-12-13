import type { DiaFluxo } from "@gestor-financeiro/auth/fluxo";
import { titulo } from "@gestor-financeiro/db/schema/pagar";
import {
  contaFinanceira,
  movimento,
} from "@gestor-financeiro/db/schema/tesouraria";
import { ORPCError } from "@orpc/server";
import { and, gte, isNull, lt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { orgProcedure } from "../../index";
import { hojeBR, somarDias } from "../pagar/datas";

const dia = z.iso.date("Data inválida");
const MAX_DIAS = 400;

/**
 * Consolidated cash flow, one row per day between de and ate. Realised =
 * movements (transfers excluded: they net to zero across accounts).
 * Forecast = títulos by due date: every non-cancelled one before today (to
 * compare with what happened), and still-open ones from today on, overdue
 * ones counted today. The balance itself is computed by `projetar`.
 */
const caixa = orgProcedure
  .input(z.object({ de: dia, ate: dia }))
  .handler(async ({ context: { tx }, input: { de, ate } }) => {
    const span = (Date.parse(ate) - Date.parse(de)) / 86_400_000;
    if (span < 0 || span > MAX_DIAS)
      throw new ORPCError("BAD_REQUEST", {
        message: `Escolha um período de até ${MAX_DIAS} dias`,
      });
    const hoje = hojeBR();
    const num = (s: ReturnType<typeof sql>) =>
      sql<number>`coalesce(${s}, 0)::bigint`.mapWith(Number);

    const [inicial] = await tx
      .select({
        saldo:
          num(sql`(select sum(${contaFinanceira.saldoInicial}) from ${contaFinanceira})
          + coalesce((select sum(${movimento.valor}) from ${movimento} where ${movimento.data} < ${de}), 0)`),
        atual:
          num(sql`(select sum(${contaFinanceira.saldoInicial}) from ${contaFinanceira})
          + coalesce((select sum(${movimento.valor}) from ${movimento}), 0)`),
      })
      .from(sql`(select 1) as um`);

    const realizado = await tx
      .select({
        data: movimento.data,
        entradas: num(
          sql`sum(${movimento.valor}) filter (where ${movimento.valor} > 0)`,
        ),
        saidas: num(
          sql`-sum(${movimento.valor}) filter (where ${movimento.valor} < 0)`,
        ),
      })
      .from(movimento)
      .where(
        and(
          isNull(movimento.transferenciaId),
          gte(movimento.data, de),
          lte(movimento.data, ate),
        ),
      )
      .groupBy(movimento.data);

    const somaNatureza = (natureza: "receber" | "pagar") =>
      num(
        sql`sum(${titulo.valor}) filter (where ${titulo.natureza} = ${natureza})`,
      );
    const passado = await tx
      .select({
        data: titulo.vencimento,
        receber: somaNatureza("receber"),
        pagar: somaNatureza("pagar"),
      })
      .from(titulo)
      .where(
        and(
          isNull(titulo.canceladoEm),
          gte(titulo.vencimento, de),
          lte(titulo.vencimento, ate),
          lt(titulo.vencimento, hoje),
        ),
      )
      .groupBy(titulo.vencimento);
    const quando = sql<string>`greatest(${titulo.vencimento}, ${hoje}::date)::text`;
    const aberto = await tx
      .select({
        data: quando,
        receber: somaNatureza("receber"),
        pagar: somaNatureza("pagar"),
      })
      .from(titulo)
      .where(
        and(
          isNull(titulo.canceladoEm),
          isNull(titulo.pagoEm),
          lte(titulo.vencimento, ate),
          sql`${quando}::date >= ${de}::date`,
        ),
      )
      .groupBy(sql`1`);
    const [atrasados] = await tx
      .select({
        receber: somaNatureza("receber"),
        pagar: somaNatureza("pagar"),
      })
      .from(titulo)
      .where(
        and(
          isNull(titulo.canceladoEm),
          isNull(titulo.pagoEm),
          lt(titulo.vencimento, hoje),
        ),
      );

    const dias: DiaFluxo[] = [];
    const por = new Map<string, DiaFluxo>();
    for (let d = de; d <= ate; d = somarDias(d, 1)) {
      const linha = {
        data: d,
        entradasRealizadas: 0,
        saidasRealizadas: 0,
        entradasPrevistas: 0,
        saidasPrevistas: 0,
      };
      dias.push(linha);
      por.set(d, linha);
    }
    for (const r of realizado) {
      const l = por.get(r.data);
      if (l) {
        l.entradasRealizadas = r.entradas;
        l.saidasRealizadas = r.saidas;
      }
    }
    for (const p of [...passado, ...aberto]) {
      const l = por.get(p.data);
      if (l) {
        l.entradasPrevistas += p.receber;
        l.saidasPrevistas += p.pagar;
      }
    }
    return {
      hoje,
      saldoInicial: inicial?.saldo ?? 0,
      saldoAtual: inicial?.atual ?? 0,
      atrasados: atrasados ?? { receber: 0, pagar: 0 },
      dias,
    };
  });

export const fluxoModule = { caixa };
