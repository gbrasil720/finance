import {
  apurar,
  nomesTributo,
  type Tributo,
  totaisPorMes,
  tributos,
  vencimentoPadrao,
} from "@gestor-financeiro/auth/fiscal";
import { ladoDaEmpresa, lerNfe } from "@gestor-financeiro/auth/nfe";
import {
  documentoFiscal,
  documentoItem,
  guiaFiscal,
} from "@gestor-financeiro/db/schema/fiscal";
import { titulo } from "@gestor-financeiro/db/schema/pagar";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { can, exige, orgProcedure } from "../../index";
import { achou, log, referencia } from "../helpers";
import { limiteAprovacao } from "../pagar";

// Reading: any member. Importing notes and launching guides: lancamento:criar.
const ler = orgProcedure.use(exige("fiscal"));
const lancar = can({ lancamento: ["criar"] }).use(exige("fiscal"));

const mesInput = z
  .string()
  .regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/, "Mês inválido");
const fimDoMes = (mes: string) => {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
};

/** Monthly totals of valid notes up to `mes`, and the tax lines for it. */
async function apuracaoDe(
  { tx, empresa }: { tx: Tx; empresa: { regime: string } },
  mes: string,
) {
  const soma = (c: typeof documentoItem.valor) =>
    sql<number>`coalesce(sum(${c}), 0)::bigint`.mapWith(Number);
  const mesDoc = sql<string>`to_char(${documentoFiscal.emissao}, 'YYYY-MM')`;
  const rows = await tx
    .select({
      mes: mesDoc,
      lado: documentoFiscal.lado,
      cfop: documentoItem.cfop,
      // Items with indTot=0 are not part of the products total (bases).
      valor:
        sql<number>`coalesce(sum(${documentoItem.valor}) filter (where ${documentoItem.incluiTotal}), 0)::bigint`.mapWith(
          Number,
        ),
      icms: soma(documentoItem.icms),
      ipi: soma(documentoItem.ipi),
    })
    .from(documentoItem)
    .innerJoin(
      documentoFiscal,
      eq(documentoFiscal.id, documentoItem.documentoId),
    )
    .where(
      and(
        isNull(documentoFiscal.canceladaEm),
        lte(documentoFiscal.emissao, fimDoMes(mes)),
      ),
    )
    .groupBy(mesDoc, documentoFiscal.lado, documentoItem.cfop);
  const meses = totaisPorMes(
    rows.map((r) => ({ ...r, lado: r.lado as "entrada" | "saida" })),
  );
  return apurar(empresa.regime as Parameters<typeof apurar>[0], meses, mes);
}

/** Guides launched for the month, with their título state. */
const guiasDe = (tx: Tx, mes: string) =>
  tx
    .select({
      tributo: guiaFiscal.tributo,
      tituloId: guiaFiscal.tituloId,
      valor: titulo.valor,
      vencimento: titulo.vencimento,
      pagoEm: titulo.pagoEm,
      canceladoEm: titulo.canceladoEm,
    })
    .from(guiaFiscal)
    .innerJoin(titulo, eq(titulo.id, guiaFiscal.tituloId))
    .where(eq(guiaFiscal.competencia, mes));

type Resultado = {
  nome: string;
  situacao: "importada" | "cancelada" | "duplicada" | "erro";
  erro?: string;
  lado?: "entrada" | "saida";
  numero?: string;
  total?: number;
};

export const fiscalModule = {
  /**
   * Imports NF-e XML files (authorized notes and cancellation events). Each
   * file gets its own result; a note already imported is skipped.
   */
  importar: lancar
    .input(
      z.object({
        arquivos: z
          .array(
            z.object({
              nome: z.string().trim().max(200),
              xml: z.string().max(1_000_000, "Arquivo grande demais"),
            }),
          )
          .min(1, "Selecione ao menos um arquivo")
          .max(50, "Importe no máximo 50 arquivos por vez"),
      }),
    )
    .handler(async ({ context, input }) => {
      const resultados: Resultado[] = [];
      for (const { nome, xml } of input.arquivos) {
        try {
          resultados.push({ nome, ...(await importarUm(context, xml)) });
        } catch (e) {
          if (e instanceof ORPCError) throw e;
          resultados.push({
            nome,
            situacao: "erro" as const,
            erro: e instanceof Error ? e.message : "Arquivo inválido",
          });
        }
      }
      const conta = (s: string) =>
        resultados.filter((r) => r.situacao === s).length;
      await log(context, "importar", "nfe", "", {
        arquivos: resultados.length,
        importadas: conta("importada"),
        canceladas: conta("cancelada"),
        erros: conta("erro"),
      });
      return resultados;
    }),

  /** Notes issued in the month (livro de entradas e saídas). */
  listar: ler
    .input(
      z.object({
        mes: mesInput,
        lado: z.enum(["entrada", "saida"]).optional(),
      }),
    )
    .handler(({ context, input }) =>
      context.tx
        .select()
        .from(documentoFiscal)
        .where(
          and(
            gte(documentoFiscal.emissao, `${input.mes}-01`),
            lte(documentoFiscal.emissao, fimDoMes(input.mes)),
            input.lado ? eq(documentoFiscal.lado, input.lado) : undefined,
          ),
        )
        .orderBy(desc(documentoFiscal.emissao), desc(documentoFiscal.numero))
        .limit(1000),
    ),

  itens: ler
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context, input }) => {
      const [doc] = await context.tx
        .select({ id: documentoFiscal.id })
        .from(documentoFiscal)
        .where(eq(documentoFiscal.id, input.id));
      achou(doc);
      return context.tx
        .select()
        .from(documentoItem)
        .where(eq(documentoItem.documentoId, input.id))
        .orderBy(asc(documentoItem.n));
    }),

  /** Taxes of the month and the guides already launched. null = Simples/MEI. */
  apuracao: ler
    .input(z.object({ mes: mesInput }))
    .handler(async ({ context, input }) => {
      const linhas = await apuracaoDe(context, input.mes);
      const guias = await guiasDe(context.tx, input.mes);
      return {
        regime: context.empresa.regime,
        linhas:
          linhas?.map((l) => ({
            ...l,
            nome: nomesTributo[l.tributo],
            vencimento: vencimentoPadrao(input.mes, l.tributo),
            guia: guias.find((g) => g.tributo === l.tributo) ?? null,
          })) ?? null,
      };
    }),

  /** Launches the month's tax as a título a pagar (once per tax and month). */
  lancarGuia: lancar
    .input(
      z.object({
        mes: mesInput,
        tributo: z.enum(tributos),
        vencimento: z.iso.date("Data inválida").optional(),
        contaId: z.uuid().optional(),
      }),
    )
    .handler(async ({ context, input }) => {
      // One launch at a time per company, so two clicks make one título.
      await context.tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('guia:' || current_setting('app.org_id', true)))`,
      );
      const linha = (await apuracaoDe(context, input.mes))?.find(
        (l) => l.tributo === input.tributo,
      );
      if (!linha) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Regime sem apuração própria (DAS)",
        });
      }
      if (linha.aRecolher <= 0) {
        throw new ORPCError("BAD_REQUEST", { message: "Nada a recolher" });
      }
      const atual = (await guiasDe(context.tx, input.mes)).find(
        (g) => g.tributo === input.tributo,
      );
      if (atual && !atual.canceladoEm) {
        throw new ORPCError("CONFLICT", {
          message: "Guia já lançada em contas a pagar",
        });
      }
      const nome = nomesTributo[input.tributo as Tributo];
      const [a, m] = input.mes.split("-");
      const limite = await limiteAprovacao(context);
      const [t] = await referencia(
        context.tx
          .insert(titulo)
          .values({
            organizationId: context.organizationId,
            natureza: "pagar",
            descricao: `${nome} ${m}/${a}`,
            valor: linha.aRecolher,
            vencimento:
              input.vencimento ?? vencimentoPadrao(input.mes, input.tributo),
            competencia: `${input.mes}-01`,
            contaId: input.contaId,
            documento: `Guia ${nome}`,
            requerAprovacao: limite !== null && linha.aRecolher >= limite,
            userId: context.session.user.id,
          })
          .returning(),
        "Categoria não encontrada",
      );
      const criado = achou(t);
      await context.tx
        .insert(guiaFiscal)
        .values({
          organizationId: context.organizationId,
          competencia: input.mes,
          tributo: input.tributo,
          tituloId: criado.id,
        })
        .onConflictDoUpdate({
          target: [
            guiaFiscal.organizationId,
            guiaFiscal.competencia,
            guiaFiscal.tributo,
          ],
          set: { tituloId: criado.id, createdAt: new Date() },
        });
      await log(context, "lancar-guia", "titulo", criado.id, {
        competencia: input.mes,
        tributo: input.tributo,
        valor: criado.valor,
      });
      return criado;
    }),
};

async function importarUm(
  context: {
    tx: Tx;
    organizationId: string;
    empresa: { cnpj: string };
    session: { user: { id: string } };
  },
  xml: string,
): Promise<Omit<Resultado, "nome">> {
  const lido = lerNfe(xml);
  if (lido.tipo === "cancelamento") {
    const [doc] = await context.tx
      .select({
        id: documentoFiscal.id,
        canceladaEm: documentoFiscal.canceladaEm,
      })
      .from(documentoFiscal)
      .where(eq(documentoFiscal.chave, lido.chave));
    if (!doc) throw new Error("Importe a NF-e antes do cancelamento");
    if (doc.canceladaEm) return { situacao: "duplicada" as const };
    await context.tx
      .update(documentoFiscal)
      .set({ canceladaEm: new Date() })
      .where(eq(documentoFiscal.id, doc.id));
    return { situacao: "cancelada" as const };
  }
  const { nfe } = lido;
  const lado = ladoDaEmpresa(nfe, context.empresa.cnpj);
  if (!lado) throw new Error("NF-e não é desta empresa");
  const [doc] = await context.tx
    .insert(documentoFiscal)
    .values({
      organizationId: context.organizationId,
      chave: nfe.chave,
      modelo: nfe.modelo,
      serie: nfe.serie,
      numero: nfe.numero,
      emissao: nfe.emissao,
      lado,
      emitenteDocumento: nfe.emitente.documento,
      emitenteNome: nfe.emitente.nome.slice(0, 200),
      destinatarioDocumento: nfe.destinatario.documento,
      destinatarioNome: nfe.destinatario.nome.slice(0, 200),
      total: nfe.total,
      produtos: nfe.produtos,
      baseIcms: nfe.baseIcms,
      icms: nfe.icms,
      icmsSt: nfe.icmsSt,
      ipi: nfe.ipi,
      pis: nfe.pis,
      cofins: nfe.cofins,
      userId: context.session.user.id,
    })
    .onConflictDoNothing()
    .returning({ id: documentoFiscal.id });
  if (!doc) return { situacao: "duplicada" as const };
  await context.tx.insert(documentoItem).values(
    nfe.itens.map((i) => ({
      ...i,
      organizationId: context.organizationId,
      documentoId: doc.id,
    })),
  );
  return {
    situacao: "importada" as const,
    lado,
    numero: nfe.numero,
    total: nfe.total,
  };
}
