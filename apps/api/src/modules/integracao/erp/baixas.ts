import crypto from "node:crypto";
import { erpBaixa } from "@gestor-financeiro/db/schema/integracao";
import { titulo } from "@gestor-financeiro/db/schema/pagar";
import { type Tx, withTenant } from "@gestor-financeiro/db/tenant";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { brutoSql } from "../../pagar/retencoes";
import { titulosDesde } from "../api";
import type { Adaptador, Baixa } from "./tipos";
import { codigoBaixa, ErroErp } from "./tipos";

type Marca = typeof erpBaixa.$inferSelect;

// A refused payment is retried on the next syncs, up to this many times.
const MAX_TENTATIVAS = 5;

// Omie's answer when the integration code was already used: the payment is
// there. ponytail: matched by wording, the message is not documented.
const repetido = (e: unknown) =>
  e instanceof ErroErp &&
  /j[aá] (foi )?(cadastrad|utilizad|existe)|duplic|repetid/i.test(e.message);

// A cancel answered "no such payment". ponytail: by wording, undocumented.
const naoExiste = (e: unknown) =>
  e instanceof ErroErp &&
  !e.incerto &&
  /n[aã]o (foi |foram )?encontrad|n[aã]o exist/i.test(e.message);

const reconectar = (e: unknown) =>
  e instanceof ErroErp && e.codigo === "reconectar";

type Ctx = {
  org: string;
  erp: string;
  conta: string;
  a: Adaptador;
  avisos: string[];
  log: (
    op: string,
    ok: boolean,
    ext: string | null,
    erro?: string | null,
  ) => Promise<unknown>;
};

/**
 * What Konto says now: paid on which day, for which gross amount. Only
 * títulos this connector imported: an id that merely looks like the ERP's
 * (typed in the app, sent through the API) never gets a payment there.
 */
async function estado(org: string, erp: string, conta: string, ids: string[]) {
  if (!ids.length) return [];
  return withTenant(org, async (tx) => {
    const rows = await tx
      .select({
        id: titulo.id,
        externoId: titulo.externoId,
        natureza: titulo.natureza,
        descricao: titulo.descricao,
        pagoEm: titulo.pagoEm,
        erpConta: titulo.erpConta,
        // The ERP has the título at its gross value: withholdings go back in.
        bruto: sql<string>`${brutoSql}`,
      })
      .from(titulo)
      .where(and(inArray(titulo.id, ids), eq(titulo.erpOrigem, erp)));
    const marcas = await tx
      .select()
      .from(erpBaixa)
      .where(inArray(erpBaixa.tituloId, ids));
    const vivas = marcas.filter(
      (m) => !["estornada", "estorno_manual"].includes(m.status),
    );
    return rows.map((t) => ({
      ...t,
      bruto: Number(t.bruto),
      marcas: vivas.filter((m) => m.tituloId === t.id && m.conta === conta),
      // Imported from, or sent to, another account of this ERP (credentials
      // replaced): its id means another document in this one.
      deOutraConta:
        t.erpConta !== conta ||
        vivas.some((m) => m.tituloId === t.id && m.conta !== conta),
    }));
  });
}

const atualizar = (org: string, id: string, v: Partial<Marca>) =>
  withTenant(org, (tx) =>
    tx
      .update(erpBaixa)
      .set({ ...v, atualizadoEm: new Date() })
      .where(eq(erpBaixa.id, id)),
  );

/**
 * Brings the ERP in line with one título: reverses payments sent that no
 * longer match Konto (reversed, or edited date or amount), then sends the
 * current one once. Every send is recorded before it leaves ("enviando"),
 * so a crash never leads to a blind second send.
 */
async function conciliar(
  c: Ctx,
  t: Awaited<ReturnType<typeof estado>>[number],
) {
  const ext = t.externoId as string;
  const base = { externoId: ext, natureza: t.natureza };
  const quer = t.pagoEm ? { pagoEm: t.pagoEm, valor: t.bruto } : null;
  if (t.deOutraConta) {
    // It belongs to the account the company connected before: nothing is
    // sent to, or undone in, the account connected now.
    if (t.pagoEm || t.marcas.length)
      c.avisos.push(
        `${t.descricao} é de outra conta do ERP: confira a baixa lá`,
      );
    return 0;
  }
  let atual: Marca | undefined;
  for (const m of t.marcas) {
    if (quer && m.pagoEm === quer.pagoEm && m.valor === quer.valor && !atual) {
      atual = m;
      continue;
    }
    const b = { ...base, codigo: m.codigo, valor: m.valor, data: m.pagoEm };
    // Never reached the ERP: nothing to undo.
    if (m.status === "falhou") {
      await atualizar(c.org, m.id, {
        status: "estornada",
        erro: "Substituída",
      });
      continue;
    }
    let baixaId = m.externoId;
    if (m.status !== "enviada") {
      // Sent without an answer: find out whether it got there.
      if (c.a.procurar) baixaId = await c.a.procurar(b);
      else if (!c.a.idempotente) {
        // It may be in the ERP: no new payment until someone checks.
        await atualizar(c.org, m.id, { status: "incerta" });
        c.avisos.push(
          `confira no ERP a baixa de ${t.descricao} de ${m.pagoEm}`,
        );
        return 0;
      }
      if (c.a.procurar && !baixaId) {
        await atualizar(c.org, m.id, {
          status: "estornada",
          // An uncertain reversal that did land, or a send that never did.
          erro: m.status === "incerta" ? null : "Não chegou ao ERP",
        });
        continue;
      }
    }
    if (!c.a.estornar) {
      // Kept (with erro, so every sync reports it) and blocking: the old
      // payment is still in the ERP.
      const erro = "Estorne esta baixa no ERP";
      await atualizar(c.org, m.id, { erro });
      c.avisos.push(`estorne no ERP a baixa de ${t.descricao} de ${m.pagoEm}`);
      await c.log(`erp:${c.erp}:estorno`, false, ext, erro);
      return 0;
    }
    try {
      await c.a.estornar({ ...b, baixaId });
      await atualizar(c.org, m.id, { status: "estornada", erro: null });
      await c.log(`erp:${c.erp}:estorno`, true, ext);
    } catch (e) {
      // Authorization revoked: the whole connection waits for the admin;
      // the marker stays as it was for when it comes back.
      if (reconectar(e)) throw e;
      const erro = e instanceof Error ? e.message : String(e);
      // The ERP says that code is not there: a send that never landed.
      // Anything else (limit, credentials, outage) proves nothing: kept.
      if (m.status !== "enviada" && naoExiste(e)) {
        await atualizar(c.org, m.id, { status: "estornada", erro });
        continue;
      }
      // No proof of a refusal (5xx, gateway, network): the reversal may have
      // landed, so the payment is no longer known to be there.
      const respondeu = e instanceof ErroErp && !e.incerto;
      await atualizar(
        c.org,
        m.id,
        respondeu ? { erro } : { erro, status: "incerta" },
      );
      c.avisos.push(`estorno da baixa de ${t.descricao}: ${erro}`);
      await c.log(`erp:${c.erp}:estorno`, false, ext, erro);
      // Do not send a new payment while the old one is still there.
      return 0;
    }
  }
  if (atual?.status === "enviada" && atual.erro) {
    // Paid again exactly as sent, and the ERP refused the reversal: the
    // payment is still there and the reversal is moot. (A reversal without
    // answer is "incerta" instead, and is looked up below.)
    await atualizar(c.org, atual.id, { erro: null });
  }
  if (!quer || atual?.status === "enviada") return 0;
  // Unknown whether it is in the ERP: an ERP that can be asked is asked
  // (below), any other needs someone to check.
  const perguntar =
    atual?.status === "enviando" ||
    (atual?.status === "incerta" && !!c.a.procurar);
  if (atual?.status === "incerta" && !perguntar) {
    c.avisos.push(
      `confira no ERP a baixa de ${t.descricao} de ${atual.pagoEm}`,
    );
    return 0;
  }
  if (atual?.status === "falhou" && atual.tentativas >= MAX_TENTATIVAS) {
    c.avisos.push(`baixa de ${t.descricao}: ${atual.erro}`);
    return 0;
  }
  if (!atual) {
    const id = crypto.randomUUID();
    [atual] = await withTenant(c.org, (tx) =>
      tx
        .insert(erpBaixa)
        .values({
          id,
          organizationId: c.org,
          erp: c.erp,
          conta: c.conta,
          tituloId: t.id,
          pagoEm: quer.pagoEm,
          valor: quer.valor,
          codigo: codigoBaixa(id),
          status: "enviando",
        })
        .returning(),
    );
  } else if (perguntar) {
    // A send from a run that died: ask the ERP before sending again.
    if (c.a.procurar) {
      const achado = await c.a.procurar({
        ...base,
        codigo: atual.codigo,
        valor: atual.valor,
        data: atual.pagoEm,
      });
      if (achado) {
        await atualizar(c.org, atual.id, {
          status: "enviada",
          externoId: achado,
          erro: null,
        });
        await c.log(`erp:${c.erp}:baixa`, true, ext);
        return 1;
      }
    } else if (!c.a.idempotente) {
      await atualizar(c.org, atual.id, { status: "incerta" });
      c.avisos.push(
        `confira no ERP a baixa de ${t.descricao} de ${atual.pagoEm}`,
      );
      return 0;
    }
    if (atual.tentativas >= MAX_TENTATIVAS) {
      // Sent this many times without an answer: no more sends. Kept and
      // reported on every sync until someone checks the ERP.
      await atualizar(c.org, atual.id, { status: "incerta" });
      c.avisos.push(
        `confira no ERP a baixa de ${t.descricao} de ${atual.pagoEm}: ${MAX_TENTATIVAS} envios sem resposta`,
      );
      return 0;
    }
  } else {
    await atualizar(c.org, atual.id, { status: "enviando" });
  }
  const m = atual as Marca;
  const b: Baixa = {
    ...base,
    codigo: m.codigo,
    valor: m.valor,
    data: m.pagoEm,
  };
  let r: { baixaId: string | null } | undefined;
  try {
    r = await c.a.baixar?.(b);
  } catch (e) {
    // Refresh refused before the payment went out: the marker stays
    // "enviando" (looked up next time) and no attempt is spent.
    if (reconectar(e)) throw e;
    if (c.a.idempotente && repetido(e)) {
      await atualizar(c.org, m.id, {
        status: "enviada",
        erro: null,
        tentativas: m.tentativas + 1,
      });
      await c.log(`erp:${c.erp}:baixa`, true, ext);
      return 1;
    }
    const erro = e instanceof Error ? e.message.slice(0, 300) : String(e);
    // The ERP answered no: safe to retry. No answer at all, or one that does
    // not prove a refusal (5xx, gateway): only an ERP that dedupes (or can
    // be asked) may get it again.
    const respondeu = e instanceof ErroErp && !e.incerto;
    await atualizar(c.org, m.id, {
      status: respondeu
        ? "falhou"
        : c.a.idempotente || c.a.procurar
          ? "enviando"
          : "incerta",
      erro,
      tentativas: m.tentativas + 1,
    });
    c.avisos.push(`baixa de ${t.descricao}: ${erro}`);
    await c.log(`erp:${c.erp}:baixa`, false, ext, erro);
    return 0;
  }
  // Accepted without its id (Bling may answer so): looked up by our code
  // now, so a later reversal targets it. Best effort: the payment is in.
  let baixaId = r?.baixaId ?? null;
  if (!baixaId && c.a.procurar)
    baixaId = await c.a.procurar(b).catch(() => null);
  // Only the ERP call decides the outcome: what follows cannot turn a
  // payment the ERP accepted into an uncertain one.
  await atualizar(c.org, m.id, {
    status: "enviada",
    externoId: baixaId,
    erro: null,
    tentativas: m.tentativas + 1,
  });
  await c.log(`erp:${c.erp}:baixa`, true, ext);
  return 1;
}

/**
 * Old payments the ERP still has and Konto no longer wants (reversed, or
 * paid on another day or amount), that no sync can undo on its own: the
 * reversal was refused (not found under our code, no permission, an ERP
 * that has none) or its outcome is unknown. Each blocks the título's new
 * payment until someone undoes it in the ERP and says so here.
 */
export async function aConferir(tx: Tx, erp: string, id?: string) {
  const q = tx
    .select({
      id: erpBaixa.id,
      tituloId: erpBaixa.tituloId,
      descricao: titulo.descricao,
      pagoEm: erpBaixa.pagoEm,
      valor: erpBaixa.valor,
      erro: erpBaixa.erro,
      pagoAgora: titulo.pagoEm,
      bruto: sql<string>`${brutoSql}`,
    })
    .from(erpBaixa)
    .innerJoin(titulo, eq(titulo.id, erpBaixa.tituloId))
    .where(
      and(
        eq(erpBaixa.erp, erp),
        id ? eq(erpBaixa.id, id) : undefined,
        or(
          eq(erpBaixa.status, "incerta"),
          and(eq(erpBaixa.status, "enviada"), isNotNull(erpBaixa.erro)),
        ),
      ),
    )
    .orderBy(erpBaixa.createdAt);
  // One marker to settle: locked against a sync deciding it meanwhile.
  const rows = await (id ? q.for("update", { of: erpBaixa }) : q);
  // The one Konto still wants is not to be undone: never offered.
  return rows
    .filter((r) => r.pagoAgora !== r.pagoEm || Number(r.bruto) !== r.valor)
    .map(({ pagoAgora: _, bruto: __, ...r }) => r);
}

/**
 * The scan cursors, by ERP account. "*" is where an account seen for the
 * first time starts (set at connection: older payments are not sent); a
 * plain cursor (written at connection) is that start.
 */
export function cursores(texto: string | null): Record<string, string> {
  if (!texto) return {};
  if (!texto.startsWith("{")) return { "*": texto };
  try {
    return JSON.parse(texto) as Record<string, string>;
  } catch {
    return {};
  }
}

/**
 * Payments back to the ERP: first the markers still pending (retries and
 * sends without an answer), then the títulos changed since the cursor,
 * saving the cursor after each page.
 */
export async function devolverBaixas(
  conexao: {
    organizationId: string;
    erp: string;
    /** contaDe() of the credentials this run uses. */
    conta: string;
    /** cursores() text: one cursor per ERP account. */
    cursorBaixas: string | null;
  },
  a: Adaptador,
  salvarCursor: (cursorBaixas: string) => Promise<unknown>,
  log: Ctx["log"],
  /** Checked before each título: false once the connection changed. */
  seguir: () => Promise<boolean> = async () => true,
) {
  const org = conexao.organizationId;
  const avisos: string[] = [];
  // A log that fails to save is reported, never taken as the ERP's answer.
  const c: Ctx = {
    org,
    erp: conexao.erp,
    conta: conexao.conta,
    a,
    avisos,
    log: (...x) =>
      log(...x).catch((e) => {
        avisos.push(
          `registro não gravado: ${e instanceof Error ? e.message.slice(0, 100) : e}`,
        );
      }),
  };
  let enviadas = 0;
  // One título's ERP error (a lookup that 404s, a missing scope) is reported
  // and leaves its marker as it was; the others go on. Anything that is not
  // about that título (reconnect, connection changed, database) stops the run.
  const um = async (t: Awaited<ReturnType<typeof estado>>[number]) => {
    try {
      return await conciliar(c, t);
    } catch (e) {
      if (!(e instanceof ErroErp) || e.codigo) throw e;
      const erro = e.message.slice(0, 300);
      avisos.push(`baixa de ${t.descricao}: ${erro}`);
      await c.log(`erp:${c.erp}:baixa`, false, t.externoId, erro);
      return 0;
    }
  };
  const pendentes = await withTenant(org, (tx) =>
    tx
      .selectDistinct({ id: erpBaixa.tituloId })
      .from(erpBaixa)
      .where(
        and(
          eq(erpBaixa.erp, conexao.erp),
          eq(erpBaixa.conta, conexao.conta),
          or(
            // Past MAX_TENTATIVAS too: reported on every sync, never
            // dropped in silence.
            inArray(erpBaixa.status, ["enviando", "falhou"]),
            // Unknown whether it reached the ERP: reported every sync.
            eq(erpBaixa.status, "incerta"),
            // A reversal the ERP refused: tried again (and reported) on
            // every sync until it goes through or is undone by hand.
            and(eq(erpBaixa.status, "enviada"), isNotNull(erpBaixa.erro)),
          ),
        ),
      ),
  );
  for (const t of await estado(
    org,
    conexao.erp,
    conexao.conta,
    pendentes.map((p) => p.id),
  )) {
    if (!(await seguir())) return { enviadas, avisos };
    enviadas += await um(t);
  }
  // Each ERP account keeps its own place: another account's scan skips
  // this one's títulos, and must not move this one past them.
  const todos = cursores(conexao.cursorBaixas);
  let cursor: string | null = todos[conexao.conta] ?? todos["*"] ?? null;
  for (let p = 0; p < 10; p++) {
    const pagina = await withTenant(org, (tx) => titulosDesde(tx, cursor, 100));
    const ids = pagina.itens
      .filter((t) => t.externoId?.startsWith(`${conexao.erp}:`))
      .map((t) => t.id);
    for (const t of await estado(org, conexao.erp, conexao.conta, ids)) {
      if (!(await seguir())) return { enviadas, avisos };
      enviadas += await um(t);
    }
    cursor = pagina.proximo;
    if (cursor) todos[conexao.conta] = cursor;
    await salvarCursor(JSON.stringify(todos));
    if (pagina.itens.length < 100) break;
  }
  return { enviadas, avisos };
}
