import { auth } from "@gestor-financeiro/auth";
import {
  ABA_DADOS,
  ABA_DRE,
  linkLooker,
  planilha,
} from "@gestor-financeiro/auth/planilha";
import { centroCusto, conta } from "@gestor-financeiro/db/schema/cadastros";
import { titulo } from "@gestor-financeiro/db/schema/pagar";
import type { Tx } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import { and, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { can } from "../../index";

const ver = can({ relatorio: ["ver"] });
const mes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const indice = (m: string) => {
  const [a, b] = m.split("-").map(Number);
  return (a as number) * 12 + (b as number);
};
const periodo = z
  .object({ de: mes, ate: mes })
  .refine(({ de, ate }) => indice(ate) - indice(de) >= 0, "Período inválido")
  .refine(({ de, ate }) => indice(ate) - indice(de) < 36, "Máximo de 36 meses");

/**
 * Accrual totals per plan account, cost centre and month ('YYYY-MM'):
 * non-cancelled títulos by competência (due date when there is none),
 * receivables positive and payables negative.
 */
function totais(tx: Tx, de: string, ate: string) {
  const data = sql`coalesce(${titulo.competencia}, ${titulo.vencimento})`;
  return tx
    .select({
      contaId: titulo.contaId,
      centroCustoId: titulo.centroCustoId,
      mes: sql<string>`to_char(${data}, 'YYYY-MM')`,
      valor:
        sql<number>`sum(case when ${titulo.natureza} = 'receber' then ${titulo.valor} else -${titulo.valor} end)::bigint`.mapWith(
          Number,
        ),
    })
    .from(titulo)
    .where(
      and(
        isNull(titulo.canceladoEm),
        sql`${data} >= ${`${de}-01`}::date`,
        sql`${data} < (${`${ate}-01`}::date + interval '1 month')`,
      ),
    )
    .groupBy(titulo.contaId, titulo.centroCustoId, sql`3`);
}

const ESCOPO = "https://www.googleapis.com/auth/drive.file";
const conectar = () =>
  new ORPCError("PRECONDITION_FAILED", {
    message: "Conecte sua conta Google para exportar",
  });

/** Google access token with drive.file, refreshed by Better Auth when expired. */
async function tokenGoogle(userId: string) {
  const t = await auth.api
    .getAccessToken({ body: { providerId: "google", userId } })
    .catch(() => null);
  if (!t?.accessToken || !t.scopes?.includes(ESCOPO)) throw conectar();
  return t.accessToken;
}

async function google<T>(token: string, url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (res.status === 401 || res.status === 403) throw conectar();
  if (!res.ok) {
    throw new ORPCError("BAD_GATEWAY", {
      message: "O Google recusou a planilha. Tente de novo.",
    });
  }
  return (await res.json()) as T;
}

export const relatoriosModule = {
  /** Totals for the DRE and expense reports; the DRE is built client-side. */
  competencia: ver
    .input(periodo)
    .handler(({ context: { tx }, input }) => totais(tx, input.de, input.ate)),

  /**
   * Creates a spreadsheet in the user's own Drive (drive.file scope: only files
   * this app creates) with a monthly DRE tab and a flat "Dados" tab, and
   * returns its link plus a Looker Studio link bound to "Dados".
   */
  planilha: ver.input(periodo).handler(async ({ context, input }) => {
    const { de, ate } = input;
    const token = await tokenGoogle(context.session.user.id);
    // ponytail: Google calls run inside the tenant transaction; fine at this size.
    const [linhas, contas, centros] = await Promise.all([
      totais(context.tx, de, ate),
      context.tx
        .select({ id: conta.id, codigo: conta.codigo, nome: conta.nome })
        .from(conta),
      context.tx
        .select({ id: centroCusto.id, nome: centroCusto.nome })
        .from(centroCusto),
    ]);
    const abas = planilha(
      linhas,
      new Map(contas.map((c) => [c.id, c])),
      new Map(centros.map((c) => [c.id, c.nome])),
      de,
      ate,
    );
    const nome = `DRE ${de} a ${ate} · Gestor Financeiro`;
    const criada = await google<{
      spreadsheetId: string;
      spreadsheetUrl: string;
    }>(token, "https://sheets.googleapis.com/v4/spreadsheets", {
      properties: { title: nome, locale: "pt_BR" },
      sheets: [
        { properties: { sheetId: ABA_DRE, title: "DRE" } },
        { properties: { sheetId: ABA_DADOS, title: "Dados" } },
      ],
    });
    // RAW: cells are stored as given, never parsed as formulas.
    await google(
      token,
      `https://sheets.googleapis.com/v4/spreadsheets/${criada.spreadsheetId}/values:batchUpdate`,
      {
        valueInputOption: "RAW",
        data: [
          { range: "DRE!A1", values: abas.dre },
          { range: "Dados!A1", values: abas.dados },
        ],
      },
    );
    return {
      planilha: criada.spreadsheetUrl,
      looker: linkLooker(criada.spreadsheetId, nome),
    };
  }),
};
