import { extratoLinha } from "@gestor-financeiro/db/schema/conciliacao";
import {
  contaFinanceira,
  movimento,
} from "@gestor-financeiro/db/schema/tesouraria";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import { and, asc, eq, gte, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { can, exige, orgProcedure } from "../../index";
import { achou, log, unico } from "../helpers";
import { somarDias } from "../pagar/datas";
import { contaAtiva } from "../tesouraria";
import { JANELA, sugerir } from "./sugerir";

// Reading the queue: any member. Importing and reconciling: conciliacao.
const conciliar = can({ conciliacao: ["executar"] }).use(exige("conciliacao"));
// Posting a new movement is also a lançamento.
const conciliarELancar = can({
  conciliacao: ["executar"],
  lancamento: ["criar"],
}).use(exige("conciliacao"));

const dia = z.iso.date("Data inválida");
const LIMITE = 1_000_000_000_000;

/** Movements of one account that no bank line reconciles yet. */
async function semPar(tx: Tx, contaId: string, de: string, ate: string) {
  return tx
    .select({
      id: movimento.id,
      data: movimento.data,
      valor: movimento.valor,
      descricao: movimento.descricao,
    })
    .from(movimento)
    .leftJoin(extratoLinha, eq(extratoLinha.movimentoId, movimento.id))
    .where(
      and(
        eq(movimento.contaId, contaId),
        isNull(extratoLinha.id),
        gte(movimento.data, de),
        lte(movimento.data, ate),
      ),
    )
    .orderBy(asc(movimento.data), asc(movimento.createdAt));
}

/** Locks one statement line under RLS; it must still be pending. */
async function linhaPendente(tx: Tx, id: string) {
  const [l] = await tx
    .select()
    .from(extratoLinha)
    .where(eq(extratoLinha.id, id))
    .for("update");
  const linha = achou(l);
  if (linha.movimentoId || linha.ignoradoEm) {
    throw new ORPCError("BAD_REQUEST", {
      message: `A linha "${linha.descricao}" já foi tratada`,
    });
  }
  return linha;
}

const importar = conciliar
  .input(
    z.object({
      contaId: z.uuid(),
      linhas: z
        .array(
          z.object({
            data: dia,
            valor: z
              .number()
              .int("Valor em centavos")
              .refine((v) => v !== 0, "Valor não pode ser zero")
              .refine((v) => Math.abs(v) <= LIMITE, "Valor alto demais"),
            descricao: z.string().trim().min(1).max(200),
            fitid: z.string().trim().max(100).nullish(),
          }),
        )
        .min(1, "O arquivo não tem lançamentos")
        .max(5000, "Importe no máximo 5.000 linhas por vez"),
    }),
  )
  .handler(async ({ context, input }) => {
    const [c] = await context.tx
      .select({ id: contaFinanceira.id })
      .from(contaFinanceira)
      .where(eq(contaFinanceira.id, input.contaId));
    achou(c);
    // Re-importing the same file adds nothing: FITID, else the nth line with
    // the same date, amount and text.
    const vistos = new Map<string, number>();
    const linhas = input.linhas.map((l) => {
      const base = `${l.data}|${l.valor}|${l.descricao}`;
      const n = (vistos.get(base) ?? 0) + 1;
      vistos.set(base, n);
      return {
        organizationId: context.organizationId,
        contaId: input.contaId,
        data: l.data,
        valor: l.valor,
        descricao: l.descricao,
        chave: l.fitid ? `f:${l.fitid}` : `h:${base}|${n}`,
        userId: context.session.user.id,
      };
    });
    const novas = await context.tx
      .insert(extratoLinha)
      .values(linhas)
      .onConflictDoNothing()
      .returning({ id: extratoLinha.id });
    await log(context, "importar", "extrato", input.contaId, {
      linhas: linhas.length,
      novas: novas.length,
    });
    return {
      importadas: novas.length,
      duplicadas: linhas.length - novas.length,
    };
  });

/** The reconciliation queue of one account, with suggested matches. */
const pendentes = orgProcedure
  .use(exige("conciliacao"))
  .input(z.object({ contaId: z.uuid() }))
  .handler(async ({ context, input }) => {
    const linhas = await context.tx
      .select({
        id: extratoLinha.id,
        data: extratoLinha.data,
        valor: extratoLinha.valor,
        descricao: extratoLinha.descricao,
      })
      .from(extratoLinha)
      .where(
        and(
          eq(extratoLinha.contaId, input.contaId),
          isNull(extratoLinha.movimentoId),
          isNull(extratoLinha.ignoradoEm),
        ),
      )
      .orderBy(asc(extratoLinha.data), asc(extratoLinha.createdAt))
      .limit(2000);
    // Movements without a bank line, over the whole imported period: a
    // receipt recorded in the system but missing from the bank shows here
    // even when every bank line is handled.
    const [periodo] = await context.tx
      .select({
        de: sql<string | null>`min(${extratoLinha.data})`,
        ate: sql<string | null>`max(${extratoLinha.data})`,
      })
      .from(extratoLinha)
      .where(eq(extratoLinha.contaId, input.contaId));
    const movimentos =
      periodo?.de && periodo.ate
        ? await semPar(
            context.tx,
            input.contaId,
            somarDias(periodo.de, -JANELA),
            somarDias(periodo.ate, JANELA),
          )
        : [];
    const [contagem] = await context.tx
      .select({
        conciliadas: sql<number>`count(${extratoLinha.movimentoId})`.mapWith(
          Number,
        ),
        ignoradas: sql<number>`count(${extratoLinha.ignoradoEm})`.mapWith(
          Number,
        ),
      })
      .from(extratoLinha)
      .where(eq(extratoLinha.contaId, input.contaId));
    return {
      linhas: linhas.map((l) => ({ ...l, sugestoes: sugerir(l, movimentos) })),
      movimentos,
      conciliadas: contagem?.conciliadas ?? 0,
      ignoradas: contagem?.ignoradas ?? 0,
    };
  });

/** Lines already handled, newest first, with the movement they matched. */
const historico = orgProcedure
  .use(exige("conciliacao"))
  .input(
    z.object({
      contaId: z.uuid(),
      situacao: z.enum(["conciliadas", "ignoradas"]),
    }),
  )
  .handler(({ context, input }) =>
    context.tx
      .select({
        id: extratoLinha.id,
        data: extratoLinha.data,
        valor: extratoLinha.valor,
        descricao: extratoLinha.descricao,
        movimentoId: extratoLinha.movimentoId,
        movimento: movimento.descricao,
        movimentoData: movimento.data,
        ignoradoEm: extratoLinha.ignoradoEm,
      })
      .from(extratoLinha)
      .leftJoin(movimento, eq(movimento.id, extratoLinha.movimentoId))
      .where(
        and(
          eq(extratoLinha.contaId, input.contaId),
          input.situacao === "conciliadas"
            ? isNotNull(extratoLinha.movimentoId)
            : isNotNull(extratoLinha.ignoradoEm),
        ),
      )
      .orderBy(sql`${extratoLinha.data} desc`)
      .limit(500),
  );

const confirmar = conciliar
  .input(
    z.object({
      pares: z
        .array(z.object({ linhaId: z.uuid(), movimentoId: z.uuid() }))
        .min(1, "Selecione ao menos um par")
        .max(500),
    }),
  )
  .handler(async ({ context, input }) => {
    for (const par of input.pares) {
      const linha = await linhaPendente(context.tx, par.linhaId);
      const [m] = await context.tx
        .select()
        .from(movimento)
        .where(eq(movimento.id, par.movimentoId));
      const mov = achou(m);
      if (mov.contaId !== linha.contaId || mov.valor !== linha.valor) {
        throw new ORPCError("BAD_REQUEST", {
          message: `"${linha.descricao}" e "${mov.descricao}" não são da mesma conta ou têm valores diferentes`,
        });
      }
      await unico(
        context.tx
          .update(extratoLinha)
          .set({ movimentoId: mov.id })
          .where(eq(extratoLinha.id, linha.id)),
        `O movimento "${mov.descricao}" já está conciliado com outra linha`,
      );
    }
    await log(context, "conciliar", "extrato", input.pares[0]?.linhaId ?? "", {
      pares: input.pares,
    });
    return { conciliadas: input.pares.length };
  });

/** Creates the movement a bank line has no match for (fees, interest). */
const lancar = conciliarELancar
  .input(
    z.object({
      linhaId: z.uuid(),
      descricao: z.string().trim().min(1).max(200).optional(),
    }),
  )
  .handler(async ({ context, input }) => {
    const linha = await linhaPendente(context.tx, input.linhaId);
    await contaAtiva(context.tx, linha.contaId, linha.data);
    const [m] = await context.tx
      .insert(movimento)
      .values({
        organizationId: context.organizationId,
        contaId: linha.contaId,
        data: linha.data,
        valor: linha.valor,
        descricao: input.descricao ?? linha.descricao,
        userId: context.session.user.id,
      })
      .returning();
    const mov = achou(m);
    await context.tx
      .update(extratoLinha)
      .set({ movimentoId: mov.id })
      .where(eq(extratoLinha.id, linha.id));
    await log(context, "lancar", "extrato", linha.id, { movimento: mov });
    return mov;
  });

const ignorar = conciliar
  .input(z.object({ linhaId: z.uuid() }))
  .handler(async ({ context, input }) => {
    const linha = await linhaPendente(context.tx, input.linhaId);
    await context.tx
      .update(extratoLinha)
      .set({ ignoradoEm: new Date() })
      .where(eq(extratoLinha.id, linha.id));
    await log(context, "ignorar", "extrato", linha.id);
    return { ok: true };
  });

/** Sends a reconciled or ignored line back to the queue. */
const desfazer = conciliar
  .input(z.object({ linhaId: z.uuid() }))
  .handler(async ({ context, input }) => {
    const [l] = await context.tx
      .select()
      .from(extratoLinha)
      .where(eq(extratoLinha.id, input.linhaId))
      .for("update");
    const linha = achou(l);
    await context.tx
      .update(extratoLinha)
      .set({ movimentoId: null, ignoradoEm: null })
      .where(eq(extratoLinha.id, linha.id));
    await log(context, "desfazer", "extrato", linha.id, {
      movimentoId: linha.movimentoId,
      ignorado: !!linha.ignoradoEm,
    });
    return { ok: true };
  });

export const conciliacaoModule = {
  importar,
  pendentes,
  historico,
  conciliar: confirmar,
  lancar,
  ignorar,
  desfazer,
};
