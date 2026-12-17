import type { RegimeTributario } from "@gestor-financeiro/auth/cnpj";
import {
  apurar,
  apurarIss,
  apurarReforma,
  type ClasseItem,
  classeCfop,
  classesItem,
  nomesIss,
  nomesTributo,
  type Tributo,
  type TributoIss,
  totaisPorMes,
  totaisVazios,
  tributos,
  tributosIss,
  vencimentoPadrao,
} from "@gestor-financeiro/auth/fiscal";
import { ladoDaEmpresa, lerNfe, type Nfe } from "@gestor-financeiro/auth/nfe";
import { ladoNfse, lerNfse, type Nfse } from "@gestor-financeiro/auth/nfse";
import {
  gerarReinf,
  nomesEventoReinf,
  type PagamentoReinf,
  RECIBO_REINF,
  type ServicoReinf,
} from "@gestor-financeiro/auth/reinf";
import {
  type Anexo,
  type AtividadeMei,
  anexos,
  apurarMei,
  apurarSimples,
  atividadesMei,
  type ConfigSimples,
  configPadrao,
  receitasPorMes,
  vencimentoDas,
} from "@gestor-financeiro/auth/simples";
import {
  type ArquivoSped,
  arquivosSped,
  camposFaltando,
  type DocSped,
  efdContribuicoes,
  efdIcmsIpi,
  latin1,
  pendenciasSped,
} from "@gestor-financeiro/auth/sped";
import { db } from "@gestor-financeiro/db";
import { organization } from "@gestor-financeiro/db/schema/auth";
import { pessoa } from "@gestor-financeiro/db/schema/cadastros";
import {
  configSimples,
  documentoFiscal,
  documentoItem,
  guiaFiscal,
} from "@gestor-financeiro/db/schema/fiscal";
import { retencao, titulo } from "@gestor-financeiro/db/schema/pagar";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { can, exige, exigirConfirmada, orgProcedure } from "../../index";
import { achou, log, referencia } from "../helpers";
import { limiteAprovacao } from "../pagar";
import { brutoSql } from "../pagar/retencoes";
import { zip } from "./zip";

// Reading: any member. Importing notes and launching guides: lancamento:criar.
// Reclassifying items: lancamento:editar.
const ler = orgProcedure.use(exige("fiscal"));
const lancar = can({ lancamento: ["criar"] }).use(exige("fiscal"));
const editar = can({ lancamento: ["editar"] }).use(exige("fiscal"));

/** One guide launch or reclassification at a time per company. */
const travarGuias = (tx: Tx) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('guia:' || current_setting('app.org_id', true)))`,
  );

const mesInput = z
  .string()
  .regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/, "Mês inválido");
const reinfInput = z.object({
  mes: mesInput,
  // Production restrita by default: see ambientesReinf.
  ambiente: z.union([z.literal(1), z.literal(2)]).default(2),
  // Receipt of each event already transmitted, by file name.
  recibos: z
    .record(
      z.string().regex(/^R-\d{4}(-[0-9A-Z]{11,14})?\.xml$/),
      z.string().regex(RECIBO_REINF, "Recibo inválido"),
    )
    .default({}),
});

// Up to R$ 100 bi, in centavos.
const centavosInput = z.number().int().min(0).max(10_000_000_000_000);
const fimDoMes = (mes: string) => {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
};

const incluiTotal = sql<boolean>`coalesce(${documentoItem.incluiTotalAjuste}, ${documentoItem.incluiTotal})`;

/** The company's DAS setup, or the defaults before it is saved. */
async function configDe(tx: Tx): Promise<ConfigSimples> {
  const [c] = await tx.select().from(configSimples);
  if (!c) return configPadrao;
  return {
    anexo: c.anexo as Anexo,
    anexoServico: c.anexoServico as Anexo | null,
    fatorR: c.fatorR,
    folha12: c.folha12,
    rbt12Ajuste: c.rbt12Ajuste,
    referencia: c.referencia,
    atividadeMei: c.atividadeMei as AtividadeMei,
  };
}

/**
 * Monthly totals of valid notes (NF-e, CT-e and NFS-e) up to `mes`: the tax
 * lines (Presumido/Real, else null), the DAS (Simples/MEI, else null) and the
 * ISS by município.
 */
async function totaisEApuracao(
  { tx, empresa }: { tx: Tx; empresa: { regime: string } },
  mes: string,
) {
  const soma = (c: typeof documentoItem.valor | typeof documentoFiscal.iss) =>
    sql<number>`coalesce(sum(${c}), 0)::bigint`.mapWith(Number);
  const mesDoc = sql<string>`to_char(${documentoFiscal.emissao}, 'YYYY-MM')`;
  const itens = await tx
    .select({
      mes: mesDoc,
      lado: documentoFiscal.lado,
      cfop: documentoItem.cfop,
      classe: documentoItem.classe,
      // Items with indTot=0 are not part of the products total (bases).
      valor:
        sql<number>`coalesce(sum(${documentoItem.valor}) filter (where ${incluiTotal}), 0)::bigint`.mapWith(
          Number,
        ),
      icms: soma(documentoItem.icms),
      ipi: soma(documentoItem.ipi),
      ibs: soma(documentoItem.ibs),
      cbs: soma(documentoItem.cbs),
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
    .groupBy(
      mesDoc,
      documentoFiscal.lado,
      documentoItem.cfop,
      documentoItem.classe,
    );
  // An NFS-e prestada has no items: it is one service revenue line, as a
  // service on an NF-e (CFOP x933), for PIS/COFINS and the DAS alike; what
  // the tomadores withheld of it is paid in advance.
  const servicos = await tx
    .select({
      mes: mesDoc,
      // Unconditional discounts are not revenue (Lei 9.718/98 art. 3 §2 I;
      // LC 123/06 art. 3 §1 for the DAS).
      valor:
        sql<number>`coalesce(sum(${documentoFiscal.servicos} - ${documentoFiscal.descontoIncondicionado}), 0)::bigint`.mapWith(
          Number,
        ),
      pisRetido: soma(documentoFiscal.pisRetido),
      cofinsRetido: soma(documentoFiscal.cofinsRetido),
    })
    .from(documentoFiscal)
    .where(
      and(
        eq(documentoFiscal.modelo, "nfse"),
        eq(documentoFiscal.lado, "saida"),
        isNull(documentoFiscal.canceladaEm),
        lte(documentoFiscal.emissao, fimDoMes(mes)),
      ),
    )
    .groupBy(mesDoc);
  const rows = [
    ...itens,
    ...servicos.map((s) => ({
      ...s,
      lado: "saida",
      cfop: "5933",
      classe: null,
      icms: 0,
      ipi: 0,
      ibs: 0,
      cbs: 0,
    })),
  ];
  const meses = totaisPorMes(
    rows.map((r) => ({
      ...r,
      lado: r.lado as "entrada" | "saida",
      classe: r.classe as ClasseItem | null,
    })),
  );
  const regime = empresa.regime as Parameters<typeof apurar>[0];
  const linhas = apurar(regime, meses, mes);
  return {
    totais: meses.find((m) => m.mes === mes) ?? totaisVazios(mes),
    linhas,
    // ponytail: Simples/MEI stay out of the 2026 test year (LC 214/2025);
    // add their lines when they can opt into IBS/CBS outside the DAS (2027).
    reforma: linhas && apurarReforma(meses, mes),
    das: await dasDe(tx, regime, rows, mes),
    iss: await issDe(tx, regime, mes),
  };
}

/** ISS lines of the month (NFS-e by competência), by município. */
async function issDe(
  tx: Tx,
  regime: Parameters<typeof apurarIss>[0],
  mes: string,
) {
  const soma = (c: typeof documentoFiscal.iss) =>
    sql<number>`coalesce(sum(${c}), 0)::bigint`.mapWith(Number);
  const municipio = sql<string>`coalesce(${documentoFiscal.municipioIncidencia}, '')`;
  const somas = await tx
    .select({
      lado: documentoFiscal.lado,
      retencao: sql<string>`coalesce(${documentoFiscal.retencaoIss}, 'nao')`,
      municipio,
      municipioNome: sql<string>`coalesce(max(${documentoFiscal.municipioIncidenciaNome}), '')`,
      base: soma(documentoFiscal.baseIss),
      iss: soma(documentoFiscal.iss),
    })
    .from(documentoFiscal)
    .where(
      and(
        eq(documentoFiscal.modelo, "nfse"),
        isNull(documentoFiscal.canceladaEm),
        gte(documentoFiscal.emissao, `${mes}-01`),
        lte(documentoFiscal.emissao, fimDoMes(mes)),
      ),
    )
    .groupBy(documentoFiscal.lado, documentoFiscal.retencaoIss, municipio);
  return apurarIss(
    regime,
    somas.map((r) => ({ ...r, lado: r.lado as "entrada" | "saida" })),
  );
}

/** The DAS of the month for Simples and MEI; null for the other regimes. */
async function dasDe(
  tx: Tx,
  regime: Parameters<typeof apurar>[0],
  rows: {
    mes: string;
    lado: string;
    cfop: string;
    classe: string | null; // the accountant's override wins over the CFOP
    valor: number;
  }[],
  mes: string,
) {
  if (regime !== "simples" && regime !== "mei") return null;
  const config = await configDe(tx);
  const receitas = receitasPorMes(
    rows.map((r) => ({
      ...r,
      lado: r.lado as "entrada" | "saida",
      classe: r.classe as ClasseItem | null,
    })),
  );
  const das =
    regime === "mei"
      ? apurarMei(config.atividadeMei, receitas, mes)
      : apurarSimples(config, receitas, mes);
  return { ...das, vencimento: vencimentoDas(mes) };
}

/**
 * The month's NF-e, CT-e and NFS-e for the SPED files, with their items.
 * Cancelled documents stay only when issued by the company (COD_SIT 02).
 */
async function docsSped(tx: Tx, mes: string, cnpj: string) {
  const docs = await tx
    .select()
    .from(documentoFiscal)
    .where(
      and(
        gte(documentoFiscal.emissao, `${mes}-01`),
        lte(documentoFiscal.emissao, fimDoMes(mes)),
        or(
          isNull(documentoFiscal.canceladaEm),
          eq(documentoFiscal.emitenteDocumento, cnpj),
        ),
      ),
    )
    .orderBy(asc(documentoFiscal.emissao), asc(documentoFiscal.numero));
  const itens = docs.length
    ? await tx
        .select()
        .from(documentoItem)
        .where(
          inArray(
            documentoItem.documentoId,
            docs.map((d) => d.id),
          ),
        )
        .orderBy(asc(documentoItem.n))
    : [];
  return docs.map(
    (d): DocSped => ({
      ...d,
      lado: d.lado as DocSped["lado"],
      cancelada: d.canceladaEm !== null,
      servico:
        d.modelo === "nfse"
          ? {
              codigo: d.servicoCodigo ?? "",
              descricao: d.servicoDescricao ?? "",
              valor: d.servicos,
              desconto: d.descontoIncondicionado,
              iss: d.iss,
              pisRetido: d.pisRetido,
              cofinsRetido: d.cofinsRetido,
              emitida: d.emitidaEm,
            }
          : null,
      itens: itens
        .filter((i) => i.documentoId === d.id)
        .map((i) => ({ ...i, classe: i.classe as ClasseItem | null })),
    }),
  );
}

/** Guides launched for the month, with their título state. */
const guiasDe = (tx: Tx, mes: string) =>
  tx
    .select({
      tributo: guiaFiscal.tributo,
      municipio: guiaFiscal.municipio,
      tituloId: guiaFiscal.tituloId,
      valor: titulo.valor,
      vencimento: titulo.vencimento,
      pagoEm: titulo.pagoEm,
      canceladoEm: titulo.canceladoEm,
    })
    .from(guiaFiscal)
    .innerJoin(titulo, eq(titulo.id, guiaFiscal.tituloId))
    .where(eq(guiaFiscal.competencia, mes));

/**
 * The company row for the tax files, which all need its CNPJ and its tax
 * regime (a company may start without either; see the first steps).
 */
async function empresaFiscal(organizationId: string) {
  const [org] = await db
    .select()
    .from(organization)
    .where(eq(organization.id, organizationId));
  const { cnpj, regimeTributario, ...resto } = achou(org);
  if (!regimeTributario)
    throw new ORPCError("BAD_REQUEST", {
      message: "Informe o regime tributário em Dados da empresa.",
    });
  if (!cnpj)
    throw new ORPCError("BAD_REQUEST", {
      message: "Informe o CNPJ em Dados da empresa para gerar este arquivo.",
    });
  return { ...resto, cnpj, regime: regimeTributario as RegimeTributario };
}

/** The company, documents and apuração behind a SPED file, and its checks. */
async function spedDo(
  context: {
    tx: Tx;
    organizationId: string;
    empresa: { regime: Parameters<typeof apurar>[0] };
  },
  mes: string,
  arquivo: ArquivoSped,
) {
  const org = await empresaFiscal(context.organizationId);
  const regime = org.regime;
  if (regime !== "presumido" && regime !== "real") {
    throw new ORPCError("BAD_REQUEST", {
      message: "Simples e MEI não entregam estes arquivos (DAS/PGDAS)",
    });
  }
  const empresa = { ...org, nome: org.name, regime };
  const docs = await docsSped(context.tx, mes, empresa.cnpj);
  const { totais, linhas } = await totaisEApuracao(context, mes);
  const linha = (t: Tributo) => {
    const l = linhas?.find((x) => x.tributo === t);
    if (!l) throw new ORPCError("INTERNAL_SERVER_ERROR");
    return l;
  };
  const pendencias = pendenciasSped(empresa, arquivo, docs, linha("icms"));
  return { empresa, docs, totais, linha, pendencias };
}

type Resultado = {
  nome: string;
  modelo?: "nfe" | "cte" | "nfse";
  situacao: "importada" | "cancelada" | "duplicada" | "erro";
  erro?: string;
  lado?: "entrada" | "saida";
  numero?: string;
  total?: number;
  aviso?: string;
};

export const fiscalModule = {
  /**
   * Imports NF-e, CT-e and NFS-e (Padrão Nacional) XML files (authorized and
   * cancellation events). Each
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

  /** Notes issued in the month (livro de entradas e saídas). modelo 57 = CT-e. */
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
        .select({ lado: documentoFiscal.lado })
        .from(documentoFiscal)
        .where(eq(documentoFiscal.id, input.id));
      const { lado } = achou(doc) as { lado: "entrada" | "saida" };
      const itens = await context.tx
        .select()
        .from(documentoItem)
        .where(eq(documentoItem.documentoId, input.id))
        .orderBy(asc(documentoItem.n));
      // sugerida: the class by CFOP; classe/incluiTotalAjuste: overrides.
      return itens.map((i) => ({ ...i, sugerida: classeCfop(i.cfop, lado) }));
    }),

  /**
   * The accountant's class and products-total flag for an item (null goes
   * back to the CFOP / XML). Blocked on cancelled notes and while a guide of
   * the note's month or a later one is launched: later months carry credit
   * balances, so their guides would be stale.
   */
  reclassificar: editar
    .input(
      z.object({
        id: z.uuid(),
        classe: z.enum(["credito", "devolucao", "receita", "outro"]).nullable(),
        incluiTotal: z.boolean().nullable(),
      }),
    )
    .handler(async ({ context, input }) => {
      await travarGuias(context.tx);
      const [atual] = await context.tx
        .select({
          item: documentoItem,
          lado: documentoFiscal.lado,
          emissao: documentoFiscal.emissao,
          canceladaEm: documentoFiscal.canceladaEm,
        })
        .from(documentoItem)
        .innerJoin(
          documentoFiscal,
          eq(documentoFiscal.id, documentoItem.documentoId),
        )
        .where(eq(documentoItem.id, input.id));
      const { item, lado, emissao, canceladaEm } = achou(atual);
      if (canceladaEm) {
        throw new ORPCError("BAD_REQUEST", { message: "Nota cancelada" });
      }
      const validas: readonly string[] =
        classesItem[lado as "entrada" | "saida"];
      if (input.classe && !validas.includes(input.classe)) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Classe inválida para nota de ${lado}`,
        });
      }
      const lancadas = await context.tx
        .select({ competencia: guiaFiscal.competencia })
        .from(guiaFiscal)
        .innerJoin(titulo, eq(titulo.id, guiaFiscal.tituloId))
        .where(
          and(
            gte(guiaFiscal.competencia, emissao.slice(0, 7)),
            isNull(titulo.canceladoEm),
          ),
        )
        .orderBy(asc(guiaFiscal.competencia));
      if (lancadas.length) {
        const meses = [...new Set(lancadas.map((g) => g.competencia))];
        throw new ORPCError("CONFLICT", {
          message: `Cancele antes as guias já lançadas de ${meses
            .map((m) => `${m.slice(5)}/${m.slice(0, 4)}`)
            .join(", ")}`,
        });
      }
      const [novo] = await context.tx
        .update(documentoItem)
        .set({ classe: input.classe, incluiTotalAjuste: input.incluiTotal })
        .where(eq(documentoItem.id, input.id))
        .returning();
      await log(context, "reclassificar", "documento_item", item.id, {
        documentoId: item.documentoId,
        antes: { classe: item.classe, incluiTotal: item.incluiTotalAjuste },
        depois: { classe: input.classe, incluiTotal: input.incluiTotal },
      });
      return {
        ...achou(novo),
        sugerida: classeCfop(item.cfop, lado as "entrada" | "saida"),
      };
    }),

  /**
   * Taxes of the month and the guides already launched: lines for Presumido
   * and Real, the DAS for Simples and MEI (the other one is null).
   */
  apuracao: ler
    .input(z.object({ mes: mesInput }))
    .handler(async ({ context, input }) => {
      const { linhas, reforma, das, iss } = await totaisEApuracao(
        context,
        input.mes,
      );
      const guias = await guiasDe(context.tx, input.mes);
      // divergente: a live guide whose value no longer matches the month
      // (a note cancelled or imported after it was launched).
      const guia = (tributo: string, aRecolher: number, municipio = "") => {
        const g = guias.find(
          (x) => x.tributo === tributo && x.municipio === municipio,
        );
        return g
          ? { ...g, divergente: !g.canceladoEm && g.valor !== aRecolher }
          : null;
      };
      return {
        regime: context.empresa.regime,
        das: das && { ...das, guia: guia("das", das.valor) },
        linhas:
          linhas?.map((l) => ({
            ...l,
            nome: nomesTributo[l.tributo],
            vencimento: vencimentoPadrao(input.mes, l.tributo),
            guia: guia(l.tributo, l.aRecolher),
          })) ?? null,
        // Informative in 2026: no guide (see apurarReforma).
        reforma,
        // Own ISS (presumido/real) and ISS withheld as tomador (any regime).
        iss: iss.map((l) => ({
          ...l,
          nome: nomesIss[l.tributo],
          vencimento: vencimentoPadrao(input.mes, l.tributo),
          guia: guia(l.tributo, l.aRecolher, l.municipio),
        })),
      };
    }),

  /**
   * What would make the PVA reject the month's SPED file (bloqueios) or what
   * the accountant should confirm (avisos), each with how to fix it. The UI
   * shows them before the download; `sped` refuses while bloqueios remain.
   */
  spedPendencias: ler
    .input(z.object({ mes: mesInput, arquivo: z.enum(arquivosSped) }))
    .handler(async ({ context, input }) => {
      const { pendencias } = await spedDo(context, input.mes, input.arquivo);
      return pendencias;
    }),

  /**
   * The month's SPED file (EFD ICMS/IPI or EFD-Contribuições) to validate in
   * the PVA and transmit there; this does not sign or send anything.
   */
  sped: ler
    .input(z.object({ mes: mesInput, arquivo: z.enum(arquivosSped) }))
    .handler(async ({ context, input }) => {
      const { empresa, docs, totais, linha, pendencias } = await spedDo(
        context,
        input.mes,
        input.arquivo,
      );
      const bloqueios = pendencias.filter((p) => p.tipo === "bloqueio");
      if (bloqueios.length) {
        throw new ORPCError("BAD_REQUEST", {
          message: bloqueios.map((p) => p.mensagem).join("; "),
          data: {
            pendencias: bloqueios,
            // The company form link of the UI.
            faltam: camposFaltando(empresa, input.arquivo),
          },
        });
      }
      // After the missing data: a company without CNPJ cannot confirm yet.
      exigirConfirmada(context.empresa);
      const texto =
        input.arquivo === "icms-ipi"
          ? efdIcmsIpi(
              empresa,
              input.mes,
              docs,
              linha("icms"),
              vencimentoPadrao(input.mes, "icms"),
            )
          : efdContribuicoes(
              empresa,
              input.mes,
              docs,
              totais,
              linha("pis"),
              linha("cofins"),
            );
      await log(context, "gerar-sped", "sped", input.arquivo, {
        competencia: input.mes,
        notas: docs.length,
      });
      const nome =
        input.arquivo === "icms-ipi" ? "EFD-ICMS-IPI" : "EFD-Contribuicoes";
      return new File(
        [latin1(texto)],
        `${nome}-${empresa.cnpj}-${input.mes}.txt`,
        { type: "text/plain; charset=iso-8859-1" },
      );
    }),

  /**
   * The month's EFD-Reinf: which events go out and their totals, plus what
   * blocks the file. Nothing is signed or sent.
   */
  reinf: ler.input(reinfInput).handler(async ({ context, input }) => {
    const r = await reinfDo(context, input);
    return {
      eventos: r.eventos.map(({ xml: _, ...e }) => ({
        ...e,
        nome: nomesEventoReinf[e.evento],
      })),
      pendencias: r.pendencias,
      avisos: r.avisos,
      // Títulos whose natureza do rendimento to fix (pagar.corrigirNatureza).
      corrigir: r.corrigir,
    };
  }),

  /**
   * The month's events as a .zip, one unsigned XML per event, for the
   * accountant to sign with the company's A1 certificate and transmit.
   */
  reinfArquivo: ler.input(reinfInput).handler(async ({ context, input }) => {
    const r = await reinfDo(context, input);
    if (r.pendencias.length)
      throw new ORPCError("BAD_REQUEST", {
        message: r.pendencias.join("; "),
        data: { pendencias: r.pendencias },
      });
    exigirConfirmada(context.empresa);
    if (!r.eventos.length)
      throw new ORPCError("BAD_REQUEST", {
        message: "Nenhuma retenção na competência: não há o que enviar",
      });
    await log(context, "gerar-reinf", "reinf", input.mes, {
      eventos: r.eventos.map((e) => e.arquivo),
      ambiente: input.ambiente,
      // Only the receipts used: the input may name files the month lacks.
      recibos: Object.fromEntries(
        r.eventos
          .filter((e) => input.recibos[e.arquivo])
          .map((e) => [e.arquivo, input.recibos[e.arquivo]]),
      ),
    });
    return new File(
      [zip(r.eventos.map((e) => ({ nome: e.arquivo, texto: e.xml })))],
      `Reinf-${r.cnpj}-${input.mes}.zip`,
      { type: "application/zip" },
    );
  }),

  /**
   * Launches the month's tax as a título a pagar (once per tax and month; ISS
   * once per município, given by its IBGE code).
   */
  lancarGuia: lancar
    .input(
      z
        .object({
          mes: mesInput,
          tributo: z.enum([...tributos, "das", ...tributosIss]),
          municipio: z
            .string()
            .regex(/^\d{7}$/, "Município inválido")
            .optional(),
          vencimento: z.iso.date("Data inválida").optional(),
          contaId: z.uuid().optional(),
        })
        .refine((i) => !i.tributo.startsWith("iss") || i.municipio, {
          message: "Informe o município do ISS",
          path: ["municipio"],
        }),
    )
    .handler(async ({ context, input }) => {
      // One launch at a time per company, so two clicks make one título.
      await travarGuias(context.tx);
      const { linhas, das, iss } = await totaisEApuracao(context, input.mes);
      const ehIss = input.tributo === "iss" || input.tributo === "iss_retido";
      const municipio = ehIss ? (input.municipio ?? "") : "";
      const linhaIss = iss.find(
        (l) => l.tributo === input.tributo && l.municipio === municipio,
      );
      const linha = ehIss
        ? linhaIss && {
            aRecolher: linhaIss.aRecolher,
            vencimento: vencimentoPadrao(input.mes, linhaIss.tributo),
          }
        : input.tributo === "das"
          ? das && {
              aRecolher: das.valor,
              vencimento: das.vencimento,
              bloqueio: das.bloqueio,
            }
          : linhas
              ?.filter((l) => l.tributo === input.tributo)
              .map((l) => ({
                ...l,
                vencimento: vencimentoPadrao(input.mes, l.tributo),
              }))[0];
      if (!linha && ehIss) {
        throw new ORPCError("BAD_REQUEST", { message: "Nada a recolher" });
      }
      if (!linha) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Tributo não apurado no regime da empresa",
        });
      }
      if ("bloqueio" in linha && linha.bloqueio) {
        throw new ORPCError("BAD_REQUEST", { message: linha.bloqueio });
      }
      if (linha.aRecolher <= 0) {
        throw new ORPCError("BAD_REQUEST", { message: "Nada a recolher" });
      }
      const atual = (await guiasDe(context.tx, input.mes)).find(
        (g) => g.tributo === input.tributo && g.municipio === municipio,
      );
      if (atual && !atual.canceladoEm) {
        throw new ORPCError("CONFLICT", {
          message: "Guia já lançada em contas a pagar",
        });
      }
      const nome = ehIss
        ? nomesIss[input.tributo as TributoIss]
        : input.tributo === "das"
          ? "DAS"
          : nomesTributo[input.tributo as Tributo];
      const local = linhaIss?.municipioNome ? ` ${linhaIss.municipioNome}` : "";
      const [a, m] = input.mes.split("-");
      const limite = await limiteAprovacao(context);
      const [t] = await referencia(
        context.tx
          .insert(titulo)
          .values({
            organizationId: context.organizationId,
            natureza: "pagar",
            descricao: `${nome} ${m}/${a}${local}`,
            valor: linha.aRecolher,
            vencimento: input.vencimento ?? linha.vencimento,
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
          municipio,
          tituloId: criado.id,
        })
        .onConflictDoUpdate({
          target: [
            guiaFiscal.organizationId,
            guiaFiscal.competencia,
            guiaFiscal.tributo,
            guiaFiscal.municipio,
          ],
          set: { tituloId: criado.id, createdAt: new Date() },
        });
      await log(context, "lancar-guia", "titulo", criado.id, {
        competencia: input.mes,
        tributo: input.tributo,
        municipio: municipio || undefined,
        valor: criado.valor,
      });
      return criado;
    }),

  /** The company's DAS setup (anexo, Fator R, payroll, RBT12 adjustment). */
  config: ler.handler(({ context }) => configDe(context.tx)),

  // Company tax setup: admins only, like the other company settings.
  salvarConfig: can({ organization: ["update"] })
    .use(exige("fiscal"))
    .input(
      z
        .object({
          anexo: z.union(anexos.map((a) => z.literal(a))),
          anexoServico: z.union(anexos.map((a) => z.literal(a))).nullable(),
          fatorR: z.boolean(),
          folha12: centavosInput.nullable(),
          rbt12Ajuste: centavosInput,
          // Month the payroll and the adjustment refer to.
          referencia: mesInput.nullable(),
          atividadeMei: z.enum(atividadesMei),
        })
        .refine(
          (c) =>
            !c.fatorR ||
            [c.anexo, c.anexoServico].some((a) => a === 3 || a === 5),
          {
            message: "O Fator R só se aplica aos anexos III e V",
            path: ["fatorR"],
          },
        ),
    )
    .handler(async ({ context, input }) => {
      const valores = { ...input, updatedAt: new Date() };
      await context.tx
        .insert(configSimples)
        .values({ ...valores, organizationId: context.organizationId })
        .onConflictDoUpdate({
          target: configSimples.organizationId,
          set: valores,
        });
      await log(context, "configurar-das", "config_simples", "", input);
      return input;
    }),
};

/**
 * One XML file. Also used by the ERP connectors (no session; `origem` is the
 * ERP the XML came from).
 */
export async function importarUm(
  context: {
    tx: Tx;
    organizationId: string;
    empresa: { cnpj: string };
    session?: { user: { id: string } };
  },
  xml: string,
  origem?: string,
): Promise<Omit<Resultado, "nome">> {
  const lido = lerNfse(xml) ?? lerNfe(xml);
  if (lido.tipo === "cancelamento") {
    const modelo = lido.chave.length === 50 ? "nfse" : undefined;
    const [doc] = await context.tx
      .select({
        id: documentoFiscal.id,
        canceladaEm: documentoFiscal.canceladaEm,
      })
      .from(documentoFiscal)
      .where(eq(documentoFiscal.chave, lido.chave));
    if (!doc) throw new Error("Importe o documento antes do cancelamento");
    if (doc.canceladaEm) return { situacao: "duplicada" as const, modelo };
    await context.tx
      .update(documentoFiscal)
      .set({ canceladaEm: new Date() })
      .where(eq(documentoFiscal.id, doc.id));
    return { situacao: "cancelada" as const, modelo };
  }
  if (lido.tipo === "nfse") return importarNfse(context, lido.nfse, origem);
  const { nfe } = lido;
  const lado = ladoDaEmpresa(nfe, context.empresa.cnpj);
  if (!lado) {
    throw new Error(
      `${nfe.modelo === "57" ? "CT-e" : "NF-e"} não é desta empresa`,
    );
  }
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
      participante:
        nfe.emitente.documento === context.empresa.cnpj
          ? nfe.destinatario.cadastro
          : nfe.emitente.cadastro,
      total: nfe.total,
      produtos: nfe.produtos,
      baseIcms: nfe.baseIcms,
      icms: nfe.icms,
      icmsSt: nfe.icmsSt,
      ipi: nfe.ipi,
      pis: nfe.pis,
      cofins: nfe.cofins,
      ibs: nfe.ibs,
      cbs: nfe.cbs,
      transporte: nfe.transporte,
      userId: context.session?.user.id ?? null,
      origem: origem ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: documentoFiscal.id });
  if (!doc) {
    await atualizarIbsCbs(context.tx, nfe);
    return { situacao: "duplicada" as const };
  }
  await context.tx.insert(documentoItem).values(
    nfe.itens.map((i) => ({
      ...i,
      organizationId: context.organizationId,
      documentoId: doc.id,
    })),
  );
  return {
    situacao: "importada" as const,
    modelo: nfe.modelo === "57" ? "cte" : "nfe",
    lado,
    numero: nfe.numero,
    total: nfe.total,
  };
}

async function importarNfse(
  context: Parameters<typeof importarUm>[0],
  n: Nfse,
  origem?: string,
): Promise<Omit<Resultado, "nome">> {
  const lado = ladoNfse(n, context.empresa.cnpj);
  if (!lado) throw new Error("NFS-e não é desta empresa");
  // A substitute imported before this note: it comes in already cancelled.
  const [substituta] = await context.tx
    .select({ numero: documentoFiscal.numero })
    .from(documentoFiscal)
    .where(eq(documentoFiscal.substituida, n.chave))
    .limit(1);
  const [doc] = await context.tx
    .insert(documentoFiscal)
    .values({
      organizationId: context.organizationId,
      chave: n.chave,
      modelo: "nfse",
      serie: n.serie,
      numero: n.numero,
      // ISS is due by competência (LC 116/03 art. 12): the note's month.
      emissao: n.competencia,
      emitidaEm: n.emissao,
      lado,
      emitenteDocumento: n.prestador.documento,
      emitenteNome: n.prestador.nome.slice(0, 200),
      destinatarioDocumento: n.tomador.documento,
      destinatarioNome: n.tomador.nome.slice(0, 200),
      participante:
        lado === "saida" ? n.tomador.cadastro : n.prestador.cadastro,
      total: n.valor,
      servicoCodigo: n.codigo,
      servicoDescricao: n.descricao,
      municipioIncidencia: n.municipio,
      municipioIncidenciaNome: n.municipioNome,
      servicos: n.valor,
      baseIss: n.base,
      aliquotaIss: n.aliquota,
      iss: n.iss,
      retencaoIss: n.retencao,
      irrfRetido: n.irrf,
      csllRetido: n.csll,
      inssRetido: n.inss,
      pisRetido: n.pis,
      cofinsRetido: n.cofins,
      descontoIncondicionado: n.desconto,
      substituida: n.substituida,
      canceladaEm: substituta ? new Date() : null,
      userId: context.session?.user.id ?? null,
      origem: origem ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: documentoFiscal.id });
  if (!doc) {
    // NFS-e imported before the parties' address (SPED 0150 COD_MUN) and
    // the issue date (A100 DT_DOC) were read get them, without other changes.
    await context.tx
      .update(documentoFiscal)
      .set({
        participante:
          lado === "saida" ? n.tomador.cadastro : n.prestador.cadastro,
        emitidaEm: n.emissao,
      })
      .where(eq(documentoFiscal.chave, n.chave));
    return { situacao: "duplicada" as const, modelo: "nfse" };
  }
  let aviso: string | undefined;
  if (substituta) {
    aviso = `Substituída pela NFS-e ${substituta.numero}: entrou cancelada`;
  } else if (n.substituida) {
    // The substitute cancels the note it replaces (cancelamento por
    // substituição), even when the event file never comes.
    const [original] = await context.tx
      .select({ id: documentoFiscal.id })
      .from(documentoFiscal)
      .where(eq(documentoFiscal.chave, n.substituida));
    if (original) {
      await context.tx
        .update(documentoFiscal)
        .set({ canceladaEm: new Date() })
        .where(
          and(
            eq(documentoFiscal.id, original.id),
            isNull(documentoFiscal.canceladaEm),
          ),
        );
    } else {
      aviso =
        "A NFS-e substituída ainda não foi importada: ela entrará cancelada";
    }
  }
  return {
    situacao: "importada" as const,
    modelo: "nfse",
    lado,
    numero: n.numero,
    total: n.valor,
    aviso,
  };
}

/**
 * Importing a note again refreshes only its IBS/CBS (and a CT-e's route):
 * notes imported before those fields were read (0031, 0036) get them without
 * other changes,
 * since the XML is not stored. Items match by nItem.
 */
async function atualizarIbsCbs(tx: Tx, nfe: Nfe) {
  const [doc] = await tx
    .update(documentoFiscal)
    .set({
      ibs: nfe.ibs,
      cbs: nfe.cbs,
      // CT-e imported before 0036 get their route for SPED D100.
      ...(nfe.transporte && { transporte: nfe.transporte }),
    })
    .where(eq(documentoFiscal.chave, nfe.chave))
    .returning({ id: documentoFiscal.id });
  if (!doc) return;
  // One statement for every item (a note may have 990).
  const itens = JSON.stringify(
    nfe.itens.map((i) => ({
      n: i.n,
      base: i.ibsCbsBase,
      p_uf: i.pIbsUf,
      p_mun: i.pIbsMun,
      p_cbs: i.pCbs,
      ibs: i.ibs,
      cbs: i.cbs,
    })),
  );
  await tx.execute(sql`
    update ${documentoItem} set
      ibs_cbs_base = x.base, p_ibs_uf = x.p_uf, p_ibs_mun = x.p_mun,
      p_cbs = x.p_cbs, ibs = x.ibs, cbs = x.cbs
    from jsonb_to_recordset(${itens}::jsonb) as x(
      n int, base bigint, p_uf numeric, p_mun numeric, p_cbs numeric,
      ibs bigint, cbs bigint
    )
    where ${documentoItem.documentoId} = ${doc.id} and ${documentoItem.n} = x.n`);
}

/**
 * The month's withholdings as EFD-Reinf events. R-4000: IRRF/CSRF of the
 * contas a pagar paid in the month (the payment is the fato gerador).
 * R-2000: INSS of the services of the month (competência, else due date;
 * with no competência the invoice date is unknown and it becomes a pendência),
 * tomados (a pagar) and prestados (a receber). Cancelled títulos are left
 * out, and so are waived withholdings except CSRF, whose base still goes.
 * ponytail: IRRF withheld by a customer (a receber) is not sent: R-4080 is
 * only for the income the company itself pays (commissions, advertising:
 * natureza 20xxx), which a título does not tell apart.
 */
async function reinfDo(
  context: { tx: Tx; organizationId: string; empresa: { regime: string } },
  { mes, ambiente, recibos }: z.infer<typeof reinfInput>,
) {
  // A missing regime would otherwise read as "simples" (classTrib).
  const empresa = await empresaFiscal(context.organizationId);
  const { tx } = context;
  const ini = `${mes}-01`;
  const fim = fimDoMes(mes);
  const bruto = sql<number>`${brutoSql}`.mapWith(Number);
  const base = {
    id: titulo.id,
    descricao: titulo.descricao,
    documento: pessoa.documento,
    bruto,
    tributo: retencao.tributo,
    base: retencao.base,
    valor: retencao.valor,
  };
  const pagos = await tx
    .select({
      ...base,
      data: titulo.pagoEm,
      aliquota: retencao.aliquota,
      natRend: titulo.naturezaRendimento,
    })
    .from(retencao)
    .innerJoin(titulo, eq(titulo.id, retencao.tituloId))
    .leftJoin(pessoa, eq(pessoa.id, titulo.pessoaId))
    .where(
      and(
        eq(titulo.natureza, "pagar"),
        isNull(titulo.canceladoEm),
        gte(titulo.pagoEm, ini),
        lte(titulo.pagoEm, fim),
        // Waived CSRF (valor 0) still goes, with its base only.
        or(
          and(eq(retencao.tributo, "irrf"), gt(retencao.valor, 0)),
          eq(retencao.tributo, "csrf"),
        ),
      ),
    )
    .orderBy(asc(titulo.pagoEm), asc(titulo.id));
  const pagamentos = new Map<string, PagamentoReinf>();
  for (const p of pagos) {
    const atual = pagamentos.get(p.id) ?? {
      id: p.id,
      titulo: p.descricao,
      documento: p.documento,
      data: p.data ?? ini,
      bruto: p.bruto,
      irrf: null,
      csrf: null,
      natRend: p.natRend,
    };
    if (p.tributo === "irrf")
      atual.irrf = { base: p.base, valor: p.valor, aliquota: p.aliquota };
    else atual.csrf = { base: p.base, valor: p.valor };
    pagamentos.set(p.id, atual);
  }

  const mesServico = sql<string>`coalesce(${titulo.competencia}, ${titulo.vencimento})`;
  const inss = await tx
    .select({
      ...base,
      natureza: titulo.natureza,
      nota: titulo.documento,
      emissao: titulo.competencia,
      aliquota: retencao.aliquota,
    })
    .from(retencao)
    .innerJoin(titulo, eq(titulo.id, retencao.tituloId))
    .leftJoin(pessoa, eq(pessoa.id, titulo.pessoaId))
    .where(
      and(
        isNull(titulo.canceladoEm),
        sql`${mesServico} between ${ini} and ${fim}`,
        eq(retencao.tributo, "inss"),
        gt(retencao.valor, 0),
      ),
    )
    .orderBy(asc(mesServico), asc(titulo.id));
  // ponytail: the invoice date is not stored; the service month stands in.
  const servicos: ServicoReinf[] = inss.map((s) => ({
    lado: s.natureza === "pagar" ? "tomado" : "prestado",
    titulo: s.descricao,
    documento: s.documento,
    nota: s.nota,
    emissao: s.emissao,
    aliquota: s.aliquota,
    bruto: s.bruto,
    base: s.base,
    valor: s.valor,
  }));

  return {
    cnpj: empresa.cnpj,
    ...gerarReinf({
      empresa,
      mes,
      pagamentos: [...pagamentos.values()],
      servicos,
      agora: new Date(),
      ambiente,
      recibos,
    }),
  };
}
