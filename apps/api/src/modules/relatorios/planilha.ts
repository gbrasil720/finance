import { auth } from "@gestor-financeiro/auth";
import { hasPermission } from "@gestor-financeiro/auth/permissions";
import {
  ABA_DADOS,
  ABA_DRE,
  formatos,
  janela,
  linkLooker,
  planilha,
} from "@gestor-financeiro/auth/planilha";
import { db } from "@gestor-financeiro/db";
import { member } from "@gestor-financeiro/db/schema/auth";
import { centroCusto, conta } from "@gestor-financeiro/db/schema/cadastros";
import { planilhaGoogle } from "@gestor-financeiro/db/schema/relatorios";
import { type Tx, withTenant } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { totais } from "./totais";

const ESCOPO = "https://www.googleapis.com/auth/drive.file";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const conectar = () =>
  new ORPCError("PRECONDITION_FAILED", {
    message: "Conecte sua conta Google para exportar",
  });
class Sumiu extends Error {}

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
  if (res.status === 404) throw new Sumiu();
  if (!res.ok) {
    throw new ORPCError("BAD_GATEWAY", {
      message: "O Google recusou a planilha. Tente de novo.",
    });
  }
  return (await res.json()) as T;
}

/** Current month in Brazil, 'YYYY-MM'. */
const mesAtual = () =>
  new Date()
    .toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })
    .slice(0, 7);

const NOME = "Relatórios · Gestor Financeiro";

/**
 * Writes the last 24 months of reports to the user's spreadsheet for the
 * current company, creating it on first use or when the user deleted it.
 * RAW values: user-controlled names are stored as text, never as formulas.
 */
export async function sincronizar(
  tx: Tx,
  organizationId: string,
  userId: string,
) {
  const token = await tokenGoogle(userId);
  const { de, ate } = janela(mesAtual());
  // ponytail: Google calls run inside the tenant transaction; fine at this size.
  const [linhas, contas, centros, [salva]] = await Promise.all([
    totais(tx, de, ate),
    tx
      .select({ id: conta.id, codigo: conta.codigo, nome: conta.nome })
      .from(conta),
    tx.select({ id: centroCusto.id, nome: centroCusto.nome }).from(centroCusto),
    tx
      .select({ spreadsheetId: planilhaGoogle.spreadsheetId })
      .from(planilhaGoogle)
      .where(eq(planilhaGoogle.userId, userId)),
  ]);
  const abas = planilha(
    linhas,
    new Map(contas.map((c) => [c.id, c])),
    new Map(centros.map((c) => [c.id, c.nome])),
    de,
    ate,
  );
  const escrever = async (id: string) => {
    await google(token, `${SHEETS}/${id}/values:batchClear`, {
      ranges: ["DRE", "Dados"],
    });
    await google(token, `${SHEETS}/${id}/values:batchUpdate`, {
      valueInputOption: "RAW",
      data: [
        { range: "DRE!A1", values: abas.dre },
        { range: "Dados!A1", values: abas.dados },
      ],
    });
    await google(token, `${SHEETS}/${id}:batchUpdate`, {
      requests: formatos(),
    });
  };
  const criar = async () => {
    const nova = await google<{ spreadsheetId: string }>(token, SHEETS, {
      properties: { title: NOME, locale: "pt_BR" },
      sheets: [
        { properties: { sheetId: ABA_DRE, title: "DRE" } },
        { properties: { sheetId: ABA_DADOS, title: "Dados" } },
      ],
    });
    await escrever(nova.spreadsheetId);
    return nova.spreadsheetId;
  };
  let id: string | undefined = salva?.spreadsheetId;
  if (id) {
    try {
      await escrever(id);
    } catch (e) {
      if (!(e instanceof Sumiu)) throw e;
      id = undefined;
    }
  }
  id ??= await criar();
  await tx
    .insert(planilhaGoogle)
    .values({ organizationId, userId, spreadsheetId: id })
    .onConflictDoUpdate({
      target: [planilhaGoogle.organizationId, planilhaGoogle.userId],
      set: { spreadsheetId: id, sincronizadaEm: sql`now()`, erro: null },
    });
  return {
    planilha: `https://docs.google.com/spreadsheets/d/${id}/edit`,
    looker: linkLooker(id, NOME),
  };
}

/**
 * Background refresh: claims spreadsheets synced over an hour ago (a day ago
 * after a failure) and rewrites them. Stops for users who left the company or
 * lost report access, so no data keeps flowing to their Drive.
 * ponytail: sequential and in-process; move to a queue if it grows.
 */
export async function sincronizarPlanilhas() {
  // Runs outside any tenant: the claim spans every company.
  const devidas = await db
    .update(planilhaGoogle)
    .set({ sincronizadaEm: sql`now()` })
    .where(
      or(
        and(
          isNull(planilhaGoogle.erro),
          lt(planilhaGoogle.sincronizadaEm, sql`now() - interval '1 hour'`),
        ),
        lt(planilhaGoogle.sincronizadaEm, sql`now() - interval '1 day'`),
      ),
    )
    .returning();
  for (const p of devidas) {
    const vinculo = await db.query.member.findFirst({
      where: and(
        eq(member.organizationId, p.organizationId),
        eq(member.userId, p.userId),
      ),
    });
    if (!vinculo || !hasPermission(vinculo.role, { relatorio: ["ver"] })) {
      await db.delete(planilhaGoogle).where(eq(planilhaGoogle.id, p.id));
      continue;
    }
    await withTenant(p.organizationId, (tx) =>
      sincronizar(tx, p.organizationId, p.userId),
    ).catch((e) =>
      db
        .update(planilhaGoogle)
        .set({ erro: e instanceof Error ? e.message : String(e) })
        .where(eq(planilhaGoogle.id, p.id)),
    );
  }
  return devidas.length;
}
