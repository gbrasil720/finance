import type { Situacao } from "@gestor-financeiro/auth/planos";
import {
  contaFinanceira,
  movimento,
  tiposConta,
} from "@gestor-financeiro/db/schema/tesouraria";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import { and, asc, eq, gte, lt, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { can, orgProcedure } from "../../index";
import { achou, log, referencia, unico } from "../helpers";

// Leitura: qualquer membro. Contas: cadastro:editar. Movimentos: lancamento:criar.
const editarConta = can({ cadastro: ["editar"] });
const lancar = can({ lancamento: ["criar"] });

const LIMITE = 1_000_000_000_000; // R$ 10 bilhões em centavos
const valor = z
  .number()
  .int("Valor em centavos")
  .positive("Informe um valor maior que zero")
  .max(LIMITE, "Valor alto demais");
const dia = z.iso.date("Data inválida");
const texto = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && !v.trim() ? undefined : v),
    z.string().trim().max(max).optional(),
  );

const contaInput = z.object({
  nome: z.string().trim().min(1, "Informe o nome").max(100),
  tipo: z.enum(tiposConta),
  banco: texto(100),
  agencia: texto(20),
  numero: texto(30),
  saldoInicial: z.number().int().min(-LIMITE).max(LIMITE).default(0),
  dataSaldoInicial: dia,
});

const nomeDuplicado = "Já existe uma conta com este nome";

/** saldo_inicial + every movement, computed in SQL (centavos, bigint). */
// Qualified by hand: drizzle drops the table name on single-table selects,
// and a bare "id" inside the subquery would bind to m.id.
const saldo = sql<number>`(conta_financeira.saldo_inicial + coalesce((
  select sum(m.valor) from ${movimento} m where m.conta_id = conta_financeira.id
), 0))::bigint`.mapWith(Number);

/** Loads an account through RLS: another company's id is simply not found. */
export async function contaAtiva(tx: Tx, id: string, data: string) {
  const [c] = await tx
    .select()
    .from(contaFinanceira)
    .where(eq(contaFinanceira.id, id));
  const conta = achou(c);
  if (!conta.ativo) {
    throw new ORPCError("BAD_REQUEST", {
      message: `A conta ${conta.nome} está desativada`,
    });
  }
  if (data < conta.dataSaldoInicial) {
    throw new ORPCError("BAD_REQUEST", {
      message: `A conta ${conta.nome} começa em ${conta.dataSaldoInicial.split("-").reverse().join("/")}`,
    });
  }
  return conta;
}

/** Active accounts other than `exceto` must leave room in the plan. */
async function cabeConta(
  { tx, plano }: { tx: Tx; plano: Situacao },
  exceto?: string,
) {
  // Serializes account-limit checks of the company until the write commits.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('contas:' || current_setting('app.org_id', true)))`,
  );
  const ativas = await tx.$count(
    contaFinanceira,
    and(
      eq(contaFinanceira.ativo, true),
      exceto ? ne(contaFinanceira.id, exceto) : undefined,
    ),
  );
  if (ativas >= plano.contas) {
    throw new ORPCError("FORBIDDEN", {
      message: `O plano ${plano.nome} permite ${plano.contas} contas ativas`,
    });
  }
}

const contaModule = {
  listar: orgProcedure
    .input(z.object({ incluirInativos: z.boolean().default(false) }))
    .handler(({ context, input }) =>
      context.tx
        .select({
          id: contaFinanceira.id,
          nome: contaFinanceira.nome,
          tipo: contaFinanceira.tipo,
          banco: contaFinanceira.banco,
          agencia: contaFinanceira.agencia,
          numero: contaFinanceira.numero,
          saldoInicial: contaFinanceira.saldoInicial,
          dataSaldoInicial: contaFinanceira.dataSaldoInicial,
          ativo: contaFinanceira.ativo,
          saldo,
        })
        .from(contaFinanceira)
        .where(
          input.incluirInativos ? undefined : eq(contaFinanceira.ativo, true),
        )
        .orderBy(asc(contaFinanceira.nome)),
    ),

  criar: editarConta.input(contaInput).handler(async ({ context, input }) => {
    await cabeConta(context);
    const [row] = await unico(
      context.tx
        .insert(contaFinanceira)
        .values({ ...input, organizationId: context.organizationId })
        .returning(),
      nomeDuplicado,
    );
    const criada = achou(row);
    await log(context, "criar", "conta-financeira", criada.id, {
      nome: criada.nome,
      saldoInicial: criada.saldoInicial,
    });
    return criada;
  }),

  atualizar: editarConta
    .input(
      z.object({
        id: z.uuid(),
        dados: z.union([contaInput, z.object({ ativo: z.boolean() })]),
      }),
    )
    .handler(async ({ context, input }) => {
      const dados = input.dados;
      if ("ativo" in dados && dados.ativo) await cabeConta(context, input.id);
      if ("dataSaldoInicial" in dados) {
        const [anterior] = await context.tx
          .select({ id: movimento.id })
          .from(movimento)
          .where(
            and(
              eq(movimento.contaId, input.id),
              lt(movimento.data, dados.dataSaldoInicial),
            ),
          )
          .limit(1);
        if (anterior) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Há movimentos antes desta data de saldo inicial",
          });
        }
      }
      const [row] = await unico(
        context.tx
          .update(contaFinanceira)
          // A full edit clears optional fields left empty (undefined is skipped).
          .set(
            "nome" in dados
              ? {
                  ...dados,
                  banco: dados.banco ?? null,
                  agencia: dados.agencia ?? null,
                  numero: dados.numero ?? null,
                }
              : dados,
          )
          .where(eq(contaFinanceira.id, input.id))
          .returning(),
        nomeDuplicado,
      );
      const atual = achou(row);
      await log(context, "atualizar", "conta-financeira", atual.id, dados);
      return atual;
    }),
};

const movimentoModule = {
  /** Entrada or saída avulsa (tarifa, aporte, retirada, ajuste). */
  lancar: lancar
    .input(
      z.object({
        contaId: z.uuid(),
        data: dia,
        tipo: z.enum(["entrada", "saida"]),
        valor,
        descricao: z.string().trim().min(1, "Informe a descrição").max(200),
      }),
    )
    .handler(async ({ context, input }) => {
      await contaAtiva(context.tx, input.contaId, input.data);
      const [row] = await context.tx
        .insert(movimento)
        .values({
          organizationId: context.organizationId,
          contaId: input.contaId,
          data: input.data,
          valor: input.tipo === "entrada" ? input.valor : -input.valor,
          descricao: input.descricao,
          userId: context.session.user.id,
        })
        .returning();
      const criado = achou(row);
      await log(context, "lancar", "movimento", criado.id, input);
      return criado;
    }),

  transferir: lancar
    .input(
      z
        .object({
          origemId: z.uuid(),
          destinoId: z.uuid(),
          data: dia,
          valor,
          descricao: texto(200),
        })
        .refine((t) => t.origemId !== t.destinoId, "Escolha contas diferentes"),
    )
    .handler(async ({ context, input }) => {
      const origem = await contaAtiva(context.tx, input.origemId, input.data);
      const destino = await contaAtiva(context.tx, input.destinoId, input.data);
      const transferenciaId = crypto.randomUUID();
      const base = {
        organizationId: context.organizationId,
        data: input.data,
        transferenciaId,
        userId: context.session.user.id,
      };
      await context.tx.insert(movimento).values([
        {
          ...base,
          contaId: origem.id,
          valor: -input.valor,
          descricao: input.descricao ?? `Transferência para ${destino.nome}`,
        },
        {
          ...base,
          contaId: destino.id,
          valor: input.valor,
          descricao: input.descricao ?? `Transferência de ${origem.nome}`,
        },
      ]);
      await log(context, "transferir", "movimento", transferenciaId, input);
      return { transferenciaId };
    }),

  /** Deletes a movement; for a transfer, both legs go together. */
  excluir: lancar
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context, input }) => {
      const [m] = await context.tx
        .select()
        .from(movimento)
        .where(eq(movimento.id, input.id));
      const alvo = achou(m);
      const removidos = await referencia(
        context.tx
          .delete(movimento)
          .where(
            alvo.transferenciaId
              ? eq(movimento.transferenciaId, alvo.transferenciaId)
              : eq(movimento.id, alvo.id),
          )
          .returning(),
        "Este movimento é a baixa de uma conta: estorne a baixa em Contas a pagar ou a receber",
      );
      await log(context, "excluir", "movimento", alvo.id, removidos);
      return { removidos: removidos.length };
    }),
};

/** Internal statement of one account with running balance. */
const extrato = orgProcedure
  .input(
    z
      .object({ contaId: z.uuid(), de: dia, ate: dia })
      .refine((p) => p.de <= p.ate, "A data inicial deve vir antes da final")
      .refine(
        (p) => Date.parse(p.ate) - Date.parse(p.de) <= 366 * 86_400_000,
        "Escolha um período de até um ano",
      ),
  )
  .handler(async ({ context, input }) => {
    const [c] = await context.tx
      .select()
      .from(contaFinanceira)
      .where(eq(contaFinanceira.id, input.contaId));
    const conta = achou(c);
    const [anterior] = await context.tx
      .select({
        soma: sql<number>`coalesce(sum(${movimento.valor}), 0)::bigint`.mapWith(
          Number,
        ),
      })
      .from(movimento)
      .where(
        and(eq(movimento.contaId, conta.id), lt(movimento.data, input.de)),
      );
    const saldoAnterior = conta.saldoInicial + (anterior?.soma ?? 0);
    const linhas = await context.tx
      .select()
      .from(movimento)
      .where(
        and(
          eq(movimento.contaId, conta.id),
          gte(movimento.data, input.de),
          lte(movimento.data, input.ate),
        ),
      )
      .orderBy(asc(movimento.data), asc(movimento.createdAt));
    let corrente = saldoAnterior;
    const movimentos = linhas.map((m) => {
      corrente += m.valor;
      return { ...m, saldo: corrente };
    });
    return { conta, saldoAnterior, movimentos, saldoFinal: corrente };
  });

export const tesourariaModule = {
  conta: contaModule,
  movimento: movimentoModule,
  extrato,
};
