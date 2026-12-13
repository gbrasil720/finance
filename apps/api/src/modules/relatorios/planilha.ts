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
import { planoDaEmpresa } from "@gestor-financeiro/auth/plano-empresa";
import { db } from "@gestor-financeiro/db";
import { member } from "@gestor-financeiro/db/schema/auth";
import { centroCusto, conta } from "@gestor-financeiro/db/schema/cadastros";
import { planilhaGoogle } from "@gestor-financeiro/db/schema/relatorios";
import { type Tx, withTenant } from "@gestor-financeiro/db/tenant";
import { ORPCError } from "@orpc/server";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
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

/** Reads everything the spreadsheet needs (one short tenant query batch). */
async function ler(tx: Tx, userId: string) {
  const { de, ate } = janela(mesAtual());
  // Sequential: one transaction is one connection, which runs one query at a time.
  const linhas = await totais(tx, de, ate);
  const contas = await tx
    .select({ id: conta.id, codigo: conta.codigo, nome: conta.nome })
    .from(conta);
  const centros = await tx
    .select({ id: centroCusto.id, nome: centroCusto.nome })
    .from(centroCusto);
  const [salva] = await tx
    .select({ spreadsheetId: planilhaGoogle.spreadsheetId })
    .from(planilhaGoogle)
    .where(eq(planilhaGoogle.userId, userId));
  const abas = planilha(
    linhas,
    new Map(contas.map((c) => [c.id, c])),
    new Map(centros.map((c) => [c.id, c.nome])),
    de,
    ate,
  );
  return { abas, salva: salva?.spreadsheetId };
}

/**
 * Writes the tabs to the saved spreadsheet, or to a new one on first use or
 * when the user deleted it; returns the spreadsheet id. No database here.
 * RAW values: user-controlled names are stored as text, never as formulas.
 */
async function enviar(
  token: string,
  abas: ReturnType<typeof planilha>,
  salva: string | undefined,
) {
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
  if (salva) {
    try {
      await escrever(salva);
      return salva;
    } catch (e) {
      if (!(e instanceof Sumiu)) throw e;
    }
  }
  const nova = await google<{ spreadsheetId: string }>(token, SHEETS, {
    properties: { title: NOME, locale: "pt_BR" },
    sheets: [
      { properties: { sheetId: ABA_DRE, title: "DRE" } },
      { properties: { sheetId: ABA_DADOS, title: "Dados" } },
    ],
  });
  await escrever(nova.spreadsheetId);
  return nova.spreadsheetId;
}

function gravar(tx: Tx, organizationId: string, userId: string, id: string) {
  return tx
    .insert(planilhaGoogle)
    .values({ organizationId, userId, spreadsheetId: id })
    .onConflictDoUpdate({
      target: [planilhaGoogle.organizationId, planilhaGoogle.userId],
      set: { spreadsheetId: id, sincronizadaEm: sql`now()`, erro: null },
    });
}

/**
 * Writes the last 24 months of reports to the user's spreadsheet for the
 * company. Without `tx` (background refresh) the reads and the final write use
 * their own short transactions, so no connection waits on Google; a request
 * passes the transaction it already holds.
 */
export async function sincronizar(
  organizationId: string,
  userId: string,
  tx?: Tx,
) {
  const naEmpresa = <T>(fn: (t: Tx) => Promise<T>) =>
    tx ? fn(tx) : withTenant(organizationId, fn);
  const token = await tokenGoogle(userId);
  const { abas, salva } = await naEmpresa((t) => ler(t, userId));
  const id = await enviar(token, abas, salva);
  await naEmpresa((t) => gravar(t, organizationId, userId, id));
  return {
    planilha: `https://docs.google.com/spreadsheets/d/${id}/edit`,
    looker: linkLooker(id, NOME),
  };
}

const LOTE = 50;
const PARALELO = 5;

/**
 * Background refresh: claims up to LOTE spreadsheets synced over an hour ago
 * (a day ago after a failure), oldest first, and rewrites them PARALELO at a
 * time. SKIP LOCKED lets several server instances claim disjoint rows. Stops
 * for users who left the company or lost report access, so no data keeps
 * flowing to their Drive. What does not fit waits for the next tick.
 */
export async function sincronizarPlanilhas() {
  // Runs outside any tenant: the claim spans every company.
  const devidas = await db
    .update(planilhaGoogle)
    .set({ sincronizadaEm: sql`now()` })
    .where(
      inArray(
        planilhaGoogle.id,
        db
          .select({ id: planilhaGoogle.id })
          .from(planilhaGoogle)
          .where(
            or(
              and(
                isNull(planilhaGoogle.erro),
                lt(
                  planilhaGoogle.sincronizadaEm,
                  sql`now() - interval '1 hour'`,
                ),
              ),
              lt(planilhaGoogle.sincronizadaEm, sql`now() - interval '1 day'`),
            ),
          )
          .orderBy(planilhaGoogle.sincronizadaEm)
          .limit(LOTE)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
  const processar = async (p: (typeof devidas)[number]) => {
    const vinculo = await db.query.member.findFirst({
      where: and(
        eq(member.organizationId, p.organizationId),
        eq(member.userId, p.userId),
      ),
    });
    if (!vinculo || !hasPermission(vinculo.role, { relatorio: ["ver"] })) {
      await db.delete(planilhaGoogle).where(eq(planilhaGoogle.id, p.id));
      return;
    }
    // Plan without the export (or read-only): keep the row, retry next hour.
    const plano = await planoDaEmpresa(p.organizationId);
    if (plano.bloqueada || !plano.recursos.includes("google")) return;
    await sincronizar(p.organizationId, p.userId).catch((e) =>
      db
        .update(planilhaGoogle)
        .set({ erro: e instanceof Error ? e.message : String(e) })
        .where(eq(planilhaGoogle.id, p.id)),
    );
  };
  const fila = [...devidas];
  await Promise.all(
    Array.from({ length: PARALELO }, async () => {
      for (let p = fila.shift(); p; p = fila.shift()) await processar(p);
    }),
  );
  return devidas.length;
}
