import { type PlanoId, planoIds } from "@gestor-financeiro/auth/planos";
import {
  categoria,
  MESES_PREVISTOS,
  nomesCategoria,
  vencimentos,
} from "@gestor-financeiro/auth/primeiros-passos";
import { auditLog } from "@gestor-financeiro/db/schema/audit";
import { onboarding } from "@gestor-financeiro/db/schema/onboarding";
import { titulo } from "@gestor-financeiro/db/schema/pagar";
import { contaFinanceira } from "@gestor-financeiro/db/schema/tesouraria";
import { ORPCError } from "@orpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { can, orgProcedure } from "../../index";
import { log } from "../helpers";
import { limiteAprovacao } from "../pagar";
import { hojeBR } from "../pagar/datas";

const LIMITE = 1_000_000_000_000;
const OBSERVACAO =
  "Estimativa dos primeiros passos. Ajuste o valor quando souber o real.";

const valores = z.object({
  saldo: z.number().int().min(-LIMITE).max(LIMITE),
  contas: z
    .array(
      z.object({
        nome: z.enum(nomesCategoria),
        valor: z.number().int().positive().max(LIMITE),
        dia: z.number().int().min(1).max(31),
      }),
    )
    .max(nomesCategoria.length)
    .refine(
      (c) => new Set(c.map((x) => x.nome)).size === c.length,
      "Cada conta entra uma vez",
    ),
});

export const onboardingModule = {
  /** Whether the company is past its first steps. */
  status: orgProcedure.handler(async ({ context }) => {
    const [row] = await context.tx.select().from(onboarding);
    // The first steps belong to whoever created the company (its audit
    // entry); an invited admin is not sent there. Without the entry (a
    // company older than the audit), any manager.
    const [criacao] = await context.tx
      .select({ userId: auditLog.userId })
      .from(auditLog)
      .where(and(eq(auditLog.action, "criar"), eq(auditLog.entity, "empresa")))
      .limit(1);
    return {
      feito: !!row,
      situacao: row?.situacao ?? null,
      criador: !criacao || criacao.userId === context.session.user.id,
    };
  }),

  /**
   * Closes the first steps once. With `valores` (the person chose "usar estes
   * valores"), the opening balance becomes the company's first account, when
   * it has none yet, and each bill becomes MESES_PREVISTOS monthly títulos.
   * Without it, nothing of the simulation is kept.
   */
  concluir: can({ organization: ["update"] })
    .input(
      z.object({
        situacao: z.enum(["concluido", "pulado"]),
        plano: z
          .enum(planoIds as [PlanoId, ...PlanoId[]])
          .nullable()
          .default(null),
        valores: valores.optional(),
      }),
    )
    .use(({ next }, input) => {
      // Skipping keeps nothing: values only come with a finished simulation.
      if (input.valores && input.situacao !== "concluido") {
        throw new ORPCError("BAD_REQUEST", {
          message: "Valores só acompanham os primeiros passos concluídos",
        });
      }
      return next();
    })
    .handler(async ({ context, input }) => {
      const [feito] = await context.tx
        .insert(onboarding)
        .values({
          organizationId: context.organizationId,
          situacao: input.situacao,
          plano: input.plano,
          valores: !!input.valores,
        })
        .onConflictDoNothing()
        .returning();
      if (!feito) {
        throw new ORPCError("CONFLICT", {
          message: "Os primeiros passos desta empresa já foram concluídos",
        });
      }
      let conta = false;
      let titulos = 0;
      if (input.valores) {
        const hoje = hojeBR();
        const [existe] = await context.tx
          .select({ id: contaFinanceira.id })
          .from(contaFinanceira)
          .limit(1);
        if (!existe) {
          await context.tx.insert(contaFinanceira).values({
            organizationId: context.organizationId,
            nome: "Conta principal",
            tipo: "corrente",
            saldoInicial: input.valores.saldo,
            dataSaldoInicial: hoje,
          });
          conta = true;
        }
        // Same rule as a título typed by hand: above the limit, it waits.
        const limite = await limiteAprovacao(context);
        const linhas = input.valores.contas.flatMap((c) => {
          const grupoId = crypto.randomUUID();
          return vencimentos(hoje, c.dia, MESES_PREVISTOS).map(
            (vencimento, i) => ({
              organizationId: context.organizationId,
              natureza: categoria(c.nome).entrada
                ? ("receber" as const)
                : ("pagar" as const),
              descricao: c.nome,
              observacao: OBSERVACAO,
              valor: c.valor,
              vencimento,
              grupoId,
              parcela: i + 1,
              parcelas: MESES_PREVISTOS,
              requerAprovacao:
                !categoria(c.nome).entrada &&
                limite !== null &&
                c.valor >= limite,
              userId: context.session.user.id,
            }),
          );
        });
        if (linhas.length) await context.tx.insert(titulo).values(linhas);
        titulos = linhas.length;
      }
      await log(context, "concluir", "onboarding", context.organizationId, {
        situacao: input.situacao,
        plano: input.plano,
        conta,
        titulos,
      });
      return { conta, titulos };
    }),
};
