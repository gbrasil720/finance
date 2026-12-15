import {
  codigosNatureza,
  levaNatureza,
  naturezaDe,
  naturezasRendimento,
} from "@gestor-financeiro/auth/natureza-rendimento";
import type { Situacao } from "@gestor-financeiro/auth/planos";
import type { TributoRetencao } from "@gestor-financeiro/auth/retencoes";
import {
  centroCusto,
  conta,
  pessoa,
} from "@gestor-financeiro/db/schema/cadastros";
import {
  configFinanceira,
  retencao,
  titulo,
} from "@gestor-financeiro/db/schema/pagar";
import {
  contaFinanceira,
  movimento,
} from "@gestor-financeiro/db/schema/tesouraria";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { can, exige, orgProcedure } from "../../index";
import { achou, fonteTitulo, log, referencia } from "../helpers";
import { contaAtiva } from "../tesouraria";
import { hojeBR, somarDias, somarMeses, statusDe } from "./datas";
import {
  calcular,
  exigirNaoGuia,
  gravarRetencoes,
  iguais,
  limparRetencoes,
  pagaPf,
  retencoesDos,
  retencoesInput,
  sincronizarGuias,
} from "./retencoes";

export { hojeBR, somarDias, somarMeses, statusDe };

// Leitura: qualquer membro. Lançar e pagar: lancamento:criar. Editar,
// cancelar e estornar: lancamento:editar. Aprovar: pagamento:aprovar.
const lancar = can({ lancamento: ["criar"] });
const editar = can({ lancamento: ["editar"] });
const aprovar = can({ pagamento: ["aprovar"] }).use(exige("aprovacao"));

const LIMITE = 1_000_000_000_000;
const valor = z
  .number()
  .int("Valor em centavos")
  .positive("Informe um valor maior que zero")
  .max(LIMITE, "Valor alto demais");
const dia = z.iso.date("Data inválida");
const opcional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (v) => (v === "" || v === null ? undefined : v),
    schema.optional(),
  );
const ids = z.array(z.uuid()).min(1, "Selecione ao menos uma conta").max(200);

const dados = z.object({
  descricao: z.string().trim().min(1, "Informe a descrição").max(200),
  pessoaId: opcional(z.uuid()),
  valor,
  vencimento: dia,
  competencia: opcional(dia),
  contaId: opcional(z.uuid()),
  centroCustoId: opcional(z.uuid()),
  contaFinanceiraId: opcional(z.uuid()),
  documento: opcional(z.string().trim().max(60)),
  observacao: opcional(z.string().trim().max(1000)),
  // With withholdings, valor is the gross amount and the título keeps the net.
  retencoes: retencoesInput.optional(),
  // EFD-Reinf natRend; kept only on a conta a pagar with IRRF withheld.
  naturezaRendimento: opcional(z.enum(codigosNatureza, "Natureza inválida")),
});
const cadastroInvalido =
  "Fornecedor, categoria, centro de custo ou conta não encontrado";

/** Approval limit; plans without approvals never hold títulos for it. */
export async function limiteAprovacao({
  tx,
  plano,
}: {
  tx: Tx;
  plano: Situacao;
}) {
  if (!plano.recursos.includes("aprovacao")) return null;
  const [c] = await tx.select().from(configFinanceira).limit(1);
  return c?.limiteAprovacao ?? null;
}

type Natureza = "pagar" | "receber";

/**
 * The natureza do rendimento only means something where the Reinf sends the
 * payment: IRRF withheld, or CSRF from a PJ (R-4020 sends CSRF alone too).
 */
const naturezaSe = (
  natureza: Natureza,
  calc: { retencoes: { tributo: string }[] } | null,
  pf: boolean,
  codigo: string | undefined,
) =>
  natureza === "pagar" &&
  calc &&
  levaNatureza({
    pf,
    irrf: calc.retencoes.some((r) => r.tributo === "irrf"),
    csrf: calc.retencoes.some((r) => r.tributo === "csrf"),
  })
    ? (codigo ?? null)
    : null;

/** Loads títulos under RLS and row locks, failing if any is missing. */
async function travar(tx: Tx, natureza: Natureza, lista: string[]) {
  const rows = await tx
    .select()
    .from(titulo)
    .where(and(inArray(titulo.id, lista), eq(titulo.natureza, natureza)))
    .for("update");
  if (rows.length !== new Set(lista).size) achou(undefined);
  return rows;
}

export function exigirAberta(t: typeof titulo.$inferSelect) {
  if (t.canceladoEm)
    throw new ORPCError("BAD_REQUEST", {
      message: `"${t.descricao}" está cancelada`,
    });
  if (t.pagoEm)
    throw new ORPCError("BAD_REQUEST", {
      message: `"${t.descricao}" já foi ${t.natureza === "pagar" ? "paga" : "recebida"}`,
    });
}

/** Shared procedures for contas a pagar and a receber. */
function titulos(natureza: Natureza) {
  const listar = orgProcedure
    .input(
      z.object({
        situacao: z
          .enum(["abertas", "pagas", "canceladas", "todas"])
          .default("abertas"),
        de: opcional(dia),
        ate: opcional(dia),
        busca: z.string().max(100).optional(),
      }),
    )
    .handler(async ({ context, input }) => {
      const where: SQL[] = [eq(titulo.natureza, natureza)];
      if (input.situacao === "abertas")
        where.push(isNull(titulo.pagoEm), isNull(titulo.canceladoEm));
      if (input.situacao === "pagas") where.push(isNotNull(titulo.pagoEm));
      if (input.situacao === "canceladas")
        where.push(isNotNull(titulo.canceladoEm));
      if (input.de) where.push(gte(titulo.vencimento, input.de));
      if (input.ate) where.push(lte(titulo.vencimento, input.ate));
      if (input.busca?.trim()) {
        const termo = `%${input.busca.trim().replace(/[%_\\]/g, "\\$&")}%`;
        where.push(
          or(
            ilike(titulo.descricao, termo),
            ilike(pessoa.nome, termo),
            ilike(titulo.documento, termo),
          ) as SQL,
        );
      }
      const hoje = hojeBR();
      // ponytail: fixed cap; paginate when a company passes 1.000 open títulos.
      const rows = await context.tx
        .select({
          titulo,
          pessoa: pessoa.nome,
          pessoaEmail: pessoa.email,
          pessoaTelefone: pessoa.telefone,
          categoria: conta.nome,
          categoriaCodigo: conta.codigo,
          centroCusto: centroCusto.nome,
          contaFinanceira: contaFinanceira.nome,
        })
        .from(titulo)
        .leftJoin(pessoa, eq(pessoa.id, titulo.pessoaId))
        .leftJoin(conta, eq(conta.id, titulo.contaId))
        .leftJoin(centroCusto, eq(centroCusto.id, titulo.centroCustoId))
        .leftJoin(
          contaFinanceira,
          eq(contaFinanceira.id, titulo.contaFinanceiraId),
        )
        .where(and(...where))
        .orderBy(asc(titulo.vencimento), asc(titulo.createdAt))
        .limit(1000);
      const ret = await retencoesDos(
        context.tx,
        rows.map((r) => r.titulo.id),
      );
      return rows.map(({ titulo: t, ...nomes }) => {
        const retencoes = ret.porTitulo.get(t.id) ?? [];
        return {
          ...t,
          ...nomes,
          status: statusDe(t, hoje),
          bruto: t.valor + retencoes.reduce((s, r) => s + r.valor, 0),
          retencoes,
          // Set on a withholding guide: the título it was withheld from.
          origem: ret.origens.get(t.id) ?? null,
          fonte: fonteTitulo(t),
        };
      });
    });

  const criar = lancar
    .input(
      dados.extend({
        repetir: z
          .object({
            modo: z.enum(["parcelado", "recorrente"]),
            vezes: z
              .number()
              .int()
              .min(2, "Mínimo de 2 vezes")
              .max(120, "Máximo de 120 vezes"),
          })
          .optional(),
      }),
    )
    .handler(async ({ context, input: { repetir, retencoes, ...base } }) => {
      const pf = await pagaPf(context.tx, natureza, base.pessoaId);
      const calc = retencoes?.length
        ? calcular(base.valor, retencoes, { pf })
        : null;
      if (calc && repetir) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Retenções valem para um título só, sem parcelas",
        });
      }
      const limite = await (natureza === "pagar"
        ? limiteAprovacao(context)
        : null);
      // Approval looks at the whole purchase, not each installment.
      const requerAprovacao = limite !== null && base.valor >= limite;
      const vezes = repetir?.vezes ?? 1;
      const parcelado = repetir?.modo === "parcelado";
      const grupoId = vezes > 1 ? crypto.randomUUID() : null;
      // Installments split the total; the first one takes the remainder.
      const parte = parcelado ? Math.floor(base.valor / vezes) : base.valor;
      const linhas = Array.from({ length: vezes }, (_, i) => ({
        ...base,
        organizationId: context.organizationId,
        natureza,
        naturezaRendimento: naturezaSe(
          natureza,
          calc,
          pf,
          base.naturezaRendimento,
        ),
        valor: calc
          ? calc.liquido
          : parcelado && i === 0
            ? base.valor - parte * (vezes - 1)
            : parte,
        vencimento: somarMeses(base.vencimento, i),
        competencia:
          base.competencia && !parcelado
            ? somarMeses(base.competencia, i)
            : base.competencia,
        grupoId,
        parcela: i + 1,
        parcelas: vezes,
        requerAprovacao,
        userId: context.session.user.id,
      }));
      if (parcelado && parte < 1) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Valor pequeno demais para tantas parcelas",
        });
      }
      const criados = await referencia(
        context.tx.insert(titulo).values(linhas).returning(),
        cadastroInvalido,
      );
      if (calc && criados[0])
        await gravarRetencoes(context, criados[0], calc, limite);
      await log(context, "criar", "titulo", criados[0]?.id ?? "", {
        descricao: base.descricao,
        valor: base.valor,
        vezes,
        modo: repetir?.modo,
        retencoes: calc?.retencoes,
      });
      return criados;
    });

  const atualizar = editar
    .input(z.object({ id: z.uuid(), dados }))
    .handler(async ({ context, input }) => {
      const [atual] = await travar(context.tx, natureza, [input.id]);
      const t = achou(atual);
      exigirAberta(t);
      exigirNaoGuia(t);
      const limite = await (natureza === "pagar"
        ? limiteAprovacao(context)
        : null);
      const { retencoes, ...d } = input.dados;
      const pf = await pagaPf(context.tx, natureza, d.pessoaId);
      const calc = retencoes?.length
        ? calcular(d.valor, retencoes, { pf })
        : null;
      const [row] = await referencia(
        context.tx
          .update(titulo)
          .set({
            ...d,
            valor: calc ? calc.liquido : d.valor,
            // A full edit clears optional fields left empty.
            pessoaId: d.pessoaId ?? null,
            competencia: d.competencia ?? null,
            contaId: d.contaId ?? null,
            centroCustoId: d.centroCustoId ?? null,
            contaFinanceiraId: d.contaFinanceiraId ?? null,
            documento: d.documento ?? null,
            observacao: d.observacao ?? null,
            naturezaRendimento: naturezaSe(
              natureza,
              calc,
              pf,
              d.naturezaRendimento,
            ),
            // Any edit voids the approval: supplier or boleto could be swapped.
            requerAprovacao: limite !== null && d.valor >= limite,
            aprovadoEm: null,
            aprovadoPor: null,
          })
          .where(eq(titulo.id, t.id))
          .returning(),
        cadastroInvalido,
      );
      const novo = achou(row);
      // A full edit also replaces the withholdings (none = remove them).
      if (calc && (await iguais(context.tx, novo, calc))) {
        await sincronizarGuias(context, novo, limite);
      } else {
        await limparRetencoes(context.tx, novo);
        if (calc) await gravarRetencoes(context, novo, calc, limite);
      }
      await log(context, "atualizar", "titulo", t.id, input.dados);
      return novo;
    });

  /** Batch settlement: each título becomes a saída (pagar) or entrada (receber). */
  const baixar = lancar
    // Rows locked in a batch can deadlock with another batch: only the
    // database is touched, so the whole settlement runs again.
    .meta({ repetivel: true })
    .input(z.object({ ids, contaFinanceiraId: z.uuid(), data: dia }))
    .handler(async ({ context, input }) => {
      const contaPg = await contaAtiva(
        context.tx,
        input.contaFinanceiraId,
        input.data,
      );
      const rows = await travar(context.tx, natureza, input.ids);
      const limite = await (natureza === "pagar"
        ? limiteAprovacao(context)
        : null);
      for (const t of rows) {
        exigirAberta(t);
        // A hold from a plan with approvals lapses on a plan without them.
        const comAprovacao = context.plano.recursos.includes("aprovacao");
        if (comAprovacao && t.requerAprovacao && !t.aprovadoEm) {
          throw new ORPCError("BAD_REQUEST", {
            message: `"${t.descricao}" aguarda aprovação`,
          });
        }
      }
      let total = 0;
      for (const t of rows) {
        const parcela = t.parcelas > 1 ? ` (${t.parcela}/${t.parcelas})` : "";
        const [m] = await context.tx
          .insert(movimento)
          .values({
            organizationId: context.organizationId,
            contaId: contaPg.id,
            data: input.data,
            valor: natureza === "pagar" ? -t.valor : t.valor,
            descricao:
              `${natureza === "pagar" ? "Pagamento" : "Recebimento"}: ${t.descricao}${parcela}`.slice(
                0,
                200,
              ),
            userId: context.session.user.id,
          })
          .returning({ id: movimento.id });
        await context.tx
          .update(titulo)
          .set({
            pagoEm: input.data,
            movimentoId: m?.id,
            contaFinanceiraId: contaPg.id,
          })
          .where(eq(titulo.id, t.id));
        // IRRF/CSRF fall due from the actual payment date.
        await sincronizarGuias(context, { ...t, pagoEm: input.data }, limite);
        total += t.valor;
      }
      await log(context, natureza, "titulo", input.ids[0] ?? "", {
        ids: input.ids,
        conta: contaPg.nome,
        data: input.data,
        total,
      });
      return { pagas: rows.length, total };
    });

  /** Undoes a settlement: the título reopens and its movement is removed. */
  const estornar = editar
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context, input }) => {
      const [atual] = await travar(context.tx, natureza, [input.id]);
      const t = achou(atual);
      if (!t.pagoEm || !t.movimentoId) {
        throw new ORPCError("BAD_REQUEST", {
          message: `"${t.descricao}" não está ${natureza === "pagar" ? "paga" : "recebida"}`,
        });
      }
      await context.tx
        .update(titulo)
        .set({ pagoEm: null, movimentoId: null })
        .where(eq(titulo.id, t.id));
      // IRRF/CSRF guides go back to the expected payment date.
      await sincronizarGuias(
        context,
        { ...t, pagoEm: null },
        await (natureza === "pagar" ? limiteAprovacao(context) : null),
      );
      await context.tx.delete(movimento).where(eq(movimento.id, t.movimentoId));
      await log(context, "estornar", "titulo", t.id, {
        pagoEm: t.pagoEm,
        valor: t.valor,
      });
      return { ok: true };
    });

  const cancelar = editar
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context, input }) => {
      const [atual] = await travar(context.tx, natureza, [input.id]);
      const t = achou(atual);
      exigirAberta(t);
      exigirNaoGuia(t);
      await limparRetencoes(context.tx, t, true);
      await context.tx
        .update(titulo)
        .set({ canceladoEm: new Date() })
        .where(eq(titulo.id, t.id));
      await log(context, "cancelar", "titulo", t.id, {
        descricao: t.descricao,
        valor: t.valor,
      });
      return { ok: true };
    });

  return { listar, criar, atualizar, baixar, estornar, cancelar };
}

const aprovarTitulos = aprovar
  .meta({ repetivel: true })
  .input(z.object({ ids }))
  .handler(async ({ context, input }) => {
    const rows = await travar(context.tx, "pagar", input.ids);
    for (const t of rows) {
      exigirAberta(t);
      if (!t.requerAprovacao || t.aprovadoEm) {
        throw new ORPCError("BAD_REQUEST", {
          message: `"${t.descricao}" não aguarda aprovação`,
        });
      }
    }
    await context.tx
      .update(titulo)
      .set({ aprovadoEm: new Date(), aprovadoPor: context.session.user.id })
      .where(inArray(titulo.id, input.ids));
    await log(context, "aprovar", "titulo", input.ids[0] ?? "", {
      ids: input.ids,
    });
    return { aprovadas: rows.length };
  });

const config = {
  obter: orgProcedure.handler(async ({ context }) => ({
    limiteAprovacao: await limiteAprovacao(context),
  })),
  definir: can({ organization: ["update"] })
    .input(z.object({ limiteAprovacao: valor.nullable() }))
    .handler(async ({ context, input }) => {
      await context.tx
        .insert(configFinanceira)
        .values({ organizationId: context.organizationId, ...input })
        .onConflictDoUpdate({
          target: configFinanceira.organizationId,
          set: input,
        });
      await log(
        context,
        "definir-limite",
        "config",
        context.organizationId,
        input,
      );
      return input;
    }),
};

/**
 * Natureza do rendimento to start the form with: the last one used for the
 * supplier, else the last one used in the category. The user may change it.
 * ponytail: the category has no natureza of its own; its latest use stands
 * in, until a default per category is asked for.
 */
const sugerirNatureza = orgProcedure
  .input(
    z.object({ pessoaId: opcional(z.uuid()), contaId: opcional(z.uuid()) }),
  )
  .handler(async ({ context, input }) => {
    // Only codes for the supplier's kind: a PF never gets a 15xxx.
    const pf = input.pessoaId
      ? await pagaPf(context.tx, "pagar", input.pessoaId)
      : null;
    const doTipo =
      pf === null
        ? undefined
        : inArray(
            titulo.naturezaRendimento,
            naturezasRendimento
              .filter((n) => n.beneficiario === (pf ? "pf" : "pj"))
              .map((n) => n.codigo),
          );
    for (const [origem, filtro] of [
      ["fornecedor", input.pessoaId && eq(titulo.pessoaId, input.pessoaId)],
      ["categoria", input.contaId && eq(titulo.contaId, input.contaId)],
    ] as const) {
      if (!filtro) continue;
      const [t] = await context.tx
        .select({ codigo: titulo.naturezaRendimento })
        .from(titulo)
        .where(
          and(
            eq(titulo.natureza, "pagar"),
            isNotNull(titulo.naturezaRendimento),
            filtro,
            doTipo,
          ),
        )
        .orderBy(desc(titulo.createdAt))
        .limit(1);
      if (t?.codigo) return { codigo: t.codigo, origem };
    }
    return null;
  });

/**
 * Changes only the natureza do rendimento, also of a paid título: the Reinf
 * is generated after the payment, and that is when a wrong or missing code
 * shows up. The open IRRF guide follows the new código de receita; a paid
 * one is left as it was.
 */
const corrigirNatureza = editar
  .input(
    z.object({
      id: z.uuid(),
      naturezaRendimento: z
        .enum(codigosNatureza, "Natureza inválida")
        .nullable(),
    }),
  )
  .handler(async ({ context, input }) => {
    const [atual] = await travar(context.tx, "pagar", [input.id]);
    const t = achou(atual);
    exigirNaoGuia(t);
    if (t.canceladoEm)
      throw new ORPCError("BAD_REQUEST", {
        message: `"${t.descricao}" está cancelada`,
      });
    const pf = await pagaPf(context.tx, "pagar", t.pessoaId);
    const tributos = (
      await context.tx
        .select({ tributo: retencao.tributo })
        .from(retencao)
        .where(eq(retencao.tituloId, t.id))
    ).map((r) => r.tributo);
    if (
      !levaNatureza({
        pf,
        irrf: tributos.includes("irrf"),
        csrf: tributos.includes("csrf"),
      })
    )
      throw new ORPCError("BAD_REQUEST", {
        message: `"${t.descricao}" não tem IRRF nem CSRF retido: não vai para a Reinf`,
      });
    const n = naturezaDe(input.naturezaRendimento);
    if (n && n.beneficiario !== (pf ? "pf" : "pj"))
      throw new ORPCError("BAD_REQUEST", {
        message: `A natureza ${n.codigo} é para pessoa ${n.beneficiario === "pf" ? "física" : "jurídica"}`,
      });
    const [row] = await context.tx
      .update(titulo)
      .set({ naturezaRendimento: input.naturezaRendimento })
      .where(eq(titulo.id, t.id))
      .returning();
    const novo = achou(row);
    await sincronizarGuias(context, novo, await limiteAprovacao(context));
    await log(context, "corrigir-natureza", "titulo", t.id, {
      descricao: t.descricao,
      antes: t.naturezaRendimento,
      depois: input.naturezaRendimento,
    });
    return novo;
  });

const { baixar: pagar, ...pagarBase } = titulos("pagar");
export const pagarModule = {
  ...pagarBase,
  pagar,
  sugerirNatureza,
  corrigirNatureza,
  aprovar: aprovarTitulos,
  config,
};

/** Receivables portfolio: aging, biggest debtors and collection times. */
const carteira = orgProcedure.handler(async ({ context }) => {
  const hoje = hojeBR();
  const aberto = and(
    eq(titulo.natureza, "receber"),
    isNull(titulo.pagoEm),
    isNull(titulo.canceladoEm),
  );
  const atraso = sql`${hoje}::date - ${titulo.vencimento}`;
  const faixa = sql<string>`case
    when ${atraso} <= 0 then 'a_vencer'
    when ${atraso} <= 30 then '1_30'
    when ${atraso} <= 60 then '31_60'
    when ${atraso} <= 90 then '61_90'
    else '90_mais' end`;
  const soma = sql<number>`sum(${titulo.valor})`.mapWith(Number);
  const quantidade = sql<number>`count(*)`.mapWith(Number);
  const aging = await context.tx
    .select({ faixa, total: soma, quantidade })
    .from(titulo)
    .where(aberto)
    .groupBy(sql`1`);
  const devedores = await context.tx
    .select({
      pessoaId: titulo.pessoaId,
      nome: pessoa.nome,
      email: pessoa.email,
      telefone: pessoa.telefone,
      total: soma,
      quantidade,
      maisAntigo: sql<string>`min(${titulo.vencimento})`,
    })
    .from(titulo)
    .leftJoin(pessoa, eq(pessoa.id, titulo.pessoaId))
    .where(and(aberto, lte(titulo.vencimento, somarDias(hoje, -1))))
    .groupBy(titulo.pessoaId, pessoa.nome, pessoa.email, pessoa.telefone)
    .orderBy(sql`sum(${titulo.valor}) desc`)
    .limit(10);
  // Last 90 days of receipts: days from sale (competência, else launch) to
  // receipt, and days paid after the due date.
  const [prazos] = await context.tx
    .select({
      prazoMedio: sql<
        number | null
      >`avg(${titulo.pagoEm} - coalesce(${titulo.competencia}, (${titulo.createdAt} at time zone 'America/Sao_Paulo')::date))::float`,
      atrasoMedio: sql<
        number | null
      >`avg(greatest(${titulo.pagoEm} - ${titulo.vencimento}, 0))::float`,
      recebimentos: quantidade,
    })
    .from(titulo)
    .where(
      and(
        eq(titulo.natureza, "receber"),
        gte(titulo.pagoEm, somarDias(hoje, -90)),
      ),
    );
  return { aging, devedores, ...prazos };
});

/**
 * Taxes clients withheld on received títulos, by month of receipt: credits to
 * offset against the company's own IRRF, CSRF, INSS and ISS.
 */
const retencoesSofridas = orgProcedure
  .input(z.object({ ano: z.number().int().min(2000).max(2100) }))
  .handler(async ({ context, input }) => {
    const mes = sql<string>`to_char(${titulo.pagoEm}, 'YYYY-MM')`;
    const rows = await context.tx
      .select({
        mes,
        tributo: retencao.tributo,
        valor: sql<number>`sum(${retencao.valor})::bigint`.mapWith(Number),
      })
      .from(retencao)
      .innerJoin(titulo, eq(titulo.id, retencao.tituloId))
      .where(
        and(
          eq(titulo.natureza, "receber"),
          isNull(titulo.canceladoEm),
          gte(titulo.pagoEm, `${input.ano}-01-01`),
          lte(titulo.pagoEm, `${input.ano}-12-31`),
        ),
      )
      .groupBy(mes, retencao.tributo)
      .orderBy(mes);
    type Mes = { mes: string; total: number } & Record<TributoRetencao, number>;
    const meses = new Map<string, Mes>();
    for (const r of rows) {
      const m = meses.get(r.mes) ?? {
        mes: r.mes,
        irrf: 0,
        csrf: 0,
        inss: 0,
        iss: 0,
        total: 0,
      };
      m[r.tributo as TributoRetencao] = r.valor;
      m.total += r.valor;
      meses.set(r.mes, m);
    }
    return [...meses.values()];
  });

const { baixar: receber, ...receberBase } = titulos("receber");
export const receberModule = {
  ...receberBase,
  receber,
  carteira,
  retencoes: retencoesSofridas,
};
