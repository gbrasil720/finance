import crypto from "node:crypto";
import { cifrar, decifrar } from "@gestor-financeiro/auth/cofre";
import { planoDaEmpresa } from "@gestor-financeiro/auth/plano-empresa";
import type { Situacao } from "@gestor-financeiro/auth/planos";
import { db } from "@gestor-financeiro/db";
import {
  erpConexao,
  integracaoLog,
} from "@gestor-financeiro/db/schema/integracao";
import { titulo } from "@gestor-financeiro/db/schema/pagar";
import { recordAudit, type Tx, withTenant } from "@gestor-financeiro/db/tenant";
import { env } from "@gestor-financeiro/env/server";
import { and, eq, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { pessoaInput } from "../../cadastros";
import { temRetencao } from "../../pagar/retencoes";
import { gravarPessoa, gravarTitulo, tituloInput, titulosDesde } from "../api";
import { pedir } from "../webhooks";
import { adaptador, type Credenciais, type Erp, nomesErp } from "./adaptadores";
import { blingToken, type CredBling } from "./bling";
import { ErroErp, type Http, type PessoaErp, type TituloErp } from "./tipos";

type Conexao = typeof erpConexao.$inferSelect;

const HORA = 3_600_000;
// Every company syncs about every 6 h; "Sincronizar agora" moves it to now.
const INTERVALO = 6 * HORA;

const chaveCofre = () => process.env.ERP_CRED_KEY ?? env.ERP_CRED_KEY;
const contexto = (org: string, erp: string) => `${org}:${erp}`;

export const cifrarCred = (org: string, c: Credenciais) =>
  cifrar(c, contexto(org, c.erp), chaveCofre());
export const decifrarCred = (
  row: Pick<Conexao, "organizationId" | "erp" | "credenciais">,
) =>
  decifrar<Credenciais>(
    row.credenciais,
    contexto(row.organizationId, row.erp),
    chaveCofre(),
  );

/** Persists refreshed tokens right away (owner pool: runs outside a request). */
const salvarCred = (row: Conexao) => async (c: Credenciais) => {
  await db
    .update(erpConexao)
    .set({ credenciais: cifrarCred(row.organizationId, c) })
    .where(eq(erpConexao.id, row.id));
};

/** The network seam: tests swap `http` for fixtures. */
export const transporte: { http: Http } = { http: pedir };

export const adaptadorDe = (row: Conexao, http: Http = transporte.http) =>
  adaptador(decifrarCred(row), http, salvarCred(row));

export const mensagem = (e: unknown) =>
  e instanceof ErroErp
    ? e.message
    : `Falha inesperada: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`;

const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const novoEstado = () => {
  const estado = crypto.randomBytes(32).toString("base64url");
  return { estado, hash: hash(estado) };
};

/**
 * Bling's redirect back: swaps the code for tokens on the connection that
 * started the authorization. The state is single use.
 */
export async function concluirBling(
  estado: string,
  code: string,
  usuario: string,
  http: Http = transporte.http,
) {
  // Bound to the admin who clicked Autorizar: a link forwarded to someone
  // else's browser cannot attach their Bling account to this company.
  const [row] = await db
    .update(erpConexao)
    .set({ oauthEstado: null })
    .where(
      and(
        eq(erpConexao.oauthEstado, hash(estado)),
        eq(erpConexao.criadoPor, usuario),
      ),
    )
    .returning();
  if (row?.erp !== "bling") {
    throw new ErroErp(
      "Autorização expirada. Clique em Autorizar de novo.",
      "expirada",
    );
  }
  let c: CredBling;
  try {
    c = await blingToken(decifrarCred(row) as unknown as CredBling, http, {
      grant_type: "authorization_code",
      code,
    });
  } catch (e) {
    // The card shows why; the redirect only says it failed.
    await db
      .update(erpConexao)
      .set({ ultimoErro: mensagem(e) })
      .where(eq(erpConexao.id, row.id));
    throw e;
  }
  await withTenant(row.organizationId, async (tx) => {
    await tx
      .update(erpConexao)
      .set({
        credenciais: cifrarCred(row.organizationId, {
          ...c,
          erp: "bling",
        } as Credenciais),
        status: "conectada",
        ultimoErro: null,
        proximaEm: new Date(),
      })
      .where(eq(erpConexao.id, row.id));
    await recordAudit(tx, {
      organizationId: row.organizationId,
      userId: row.criadoPor,
      action: "autorizar",
      entity: "erp",
      entityId: row.id,
      data: { erp: "bling" },
    });
  });
  return row.organizationId;
}

/**
 * Claims due connections across companies (lease like the webhooks) and
 * syncs each. Called every 30 s by the server.
 */
export async function sincronizarErps(http: Http = transporte.http) {
  const devidas = await db
    .update(erpConexao)
    .set({
      proximaEm: sql`now() + interval '15 minutes'`,
      emExecucao: sql`now()`,
    })
    .where(
      inArray(
        erpConexao.id,
        db
          .select({ id: erpConexao.id })
          .from(erpConexao)
          .where(
            and(
              lte(erpConexao.proximaEm, sql`now()`),
              ne(erpConexao.status, "pendente"),
              or(
                isNull(erpConexao.emExecucao),
                lt(erpConexao.emExecucao, sql`now() - interval '2 hours'`),
              ),
            ),
          )
          .orderBy(erpConexao.proximaEm)
          .limit(5)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
  await Promise.all(devidas.map((c) => sincronizarConexao(c, http)));
  return devidas.length;
}

export async function sincronizarConexao(
  row: Conexao,
  http: Http = transporte.http,
) {
  const org = row.organizationId;
  const plano = await planoDaEmpresa(org);
  const fim = (extra: Partial<Conexao>, ms: number) =>
    db
      .update(erpConexao)
      .set({
        proximaEm: new Date(Date.now() + ms),
        emExecucao: null,
        ...extra,
      })
      .where(eq(erpConexao.id, row.id));
  if (!plano.recursos.includes("api") || plano.bloqueada) return fim({}, HORA);
  const registrar = (
    operacao: string,
    ok: boolean,
    externoId: string | null,
    erro: string | null = null,
  ) =>
    withTenant(org, (tx) =>
      tx
        .insert(integracaoLog)
        .values({ organizationId: org, operacao, externoId, ok, erro }),
    );
  try {
    const a = adaptadorDe(row, http);
    const dados = await a.importar();
    const r = await withTenant(org, (tx) =>
      gravar({ tx, organizationId: org, plano }, row.erp as Erp, dados),
    );
    const b = a.baixar
      ? await devolver(row, a.baixar, registrar)
      : { enviadas: 0, falhas: [] as string[], cursor: row.cursorBaixas };
    const resumo = [
      `${r.pessoas} cadastros`,
      `${r.titulos} títulos`,
      r.cancelados ? `${r.cancelados} cancelados` : "",
      b.enviadas ? `${b.enviadas} baixas enviadas` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const falhas = [...r.falhas, ...b.falhas];
    const erro = falhas.length
      ? `${falhas.length} ${falhas.length === 1 ? "item não importado" : "itens não importados"}. Ex.: ${falhas[0]}`.slice(
          0,
          500,
        )
      : null;
    await registrar(`erp:${row.erp}`, !erro, resumo, erro);
    await fim(
      {
        status: "conectada",
        ultimaSincronizacao: new Date(),
        ultimoResumo: resumo,
        ultimoErro: erro,
        cursorBaixas: b.cursor,
      },
      INTERVALO,
    );
  } catch (e) {
    const erro = mensagem(e);
    await registrar(`erp:${row.erp}`, false, null, erro);
    await fim({ status: "erro", ultimoErro: erro }, HORA / 2);
  }
}

type Escrita = { tx: Tx; organizationId: string; plano: Situacao };

/**
 * Writes what the ERP listed, idempotent by externoId: cadastros first, then
 * open títulos. Each record runs in its own savepoint, so one bad record is
 * reported and skipped without losing the rest.
 */
export async function gravar(
  c: Escrita,
  erp: Erp,
  { pessoas, titulos }: { pessoas: PessoaErp[]; titulos: TituloErp[] },
) {
  const falhas: string[] = [];
  const tentar = async <T>(rotulo: string, fn: (tx: Tx) => Promise<T>) => {
    try {
      return await c.tx.transaction(fn);
    } catch (e) {
      falhas.push(
        `${rotulo}: ${e instanceof Error ? e.message : String(e)}`.slice(
          0,
          200,
        ),
      );
      return undefined;
    }
  };

  // Role from the títulos when the ERP list has none (Bling, untagged Omie).
  const papel = new Map<string, { cliente: boolean; fornecedor: boolean }>();
  for (const t of titulos) {
    if (!t.pessoa) continue;
    const p = papel.get(t.pessoa) ?? { cliente: false, fornecedor: false };
    if (t.natureza === "pagar") p.fornecedor = true;
    else p.cliente = true;
    papel.set(t.pessoa, p);
  }
  // One CPF/CNPJ = one cadastro (Protheus has clients and suppliers apart).
  const porDocumento = new Map<string, PessoaErp>();
  const apelido = new Map<string, string>();
  const unicas: PessoaErp[] = [];
  for (const p0 of pessoas) {
    const usado = papel.get(p0.externoId);
    const p = {
      ...p0,
      cliente: p0.cliente || !!usado?.cliente,
      fornecedor: p0.fornecedor || !!usado?.fornecedor,
    };
    const doc = p.documento?.replace(/[^\dA-Za-z]/g, "").toUpperCase();
    const ja = doc ? porDocumento.get(doc) : undefined;
    if (ja) {
      ja.cliente ||= p.cliente;
      ja.fornecedor ||= p.fornecedor;
      apelido.set(p.externoId, ja.externoId);
      continue;
    }
    if (doc) porDocumento.set(doc, p);
    unicas.push(p);
  }

  const gravadas = new Set<string>();
  for (const p of unicas) {
    if (!p.nome) continue;
    const base = {
      nome: p.nome.slice(0, 200),
      documento: p.documento,
      email: p.email,
      telefone: p.telefone?.slice(0, 40),
      // Neither flag in the ERP and no título: most ERP contacts are clients.
      cliente: p.cliente || !p.fornecedor,
      fornecedor: p.fornecedor,
    };
    // A bad CPF/CNPJ or e-mail in the ERP does not keep the cadastro out.
    const ok =
      pessoaInput.safeParse(base).data ??
      pessoaInput.safeParse({ ...base, documento: undefined, email: undefined })
        .data;
    if (!ok) {
      falhas.push(`${p.nome}: cadastro inválido`);
      continue;
    }
    const r = await tentar(p.nome, (tx) =>
      gravarPessoa({ ...c, tx }, p.externoId, ok),
    );
    if (r) gravadas.add(p.externoId);
  }

  const locais = new Map(
    (
      await c.tx
        .select({
          id: titulo.id,
          externoId: titulo.externoId,
          pagoEm: titulo.pagoEm,
          canceladoEm: titulo.canceladoEm,
        })
        .from(titulo)
        .where(
          inArray(
            titulo.externoId,
            titulos.map((t) => t.externoId),
          ),
        )
    ).map((t) => [t.externoId, t]),
  );
  let gravados = 0;
  let cancelados = 0;
  for (const t of titulos) {
    const local = locais.get(t.externoId);
    // Settled or cancelled in Konto: Konto has the last word.
    if (local && (local.pagoEm || local.canceladoEm)) continue;
    if (t.situacao === "cancelado") {
      if (!local) continue;
      const ok = await tentar(t.descricao, async (tx) => {
        if (await temRetencao(tx, local.id)) return false;
        await tx
          .update(titulo)
          .set({ canceladoEm: new Date() })
          .where(eq(titulo.id, local.id));
        await recordAudit(tx, {
          organizationId: c.organizationId,
          userId: null,
          action: "cancelar",
          entity: "titulo",
          entityId: local.id,
          data: { externoId: t.externoId, erp },
        });
        return true;
      });
      if (ok) cancelados++;
      continue;
    }
    // ponytail: paid in the ERP is not imported nor settled here; payments
    // enter Konto through conciliação, where the bank statement proves them.
    if (t.situacao === "pago") continue;
    const pessoa = apelido.get(t.pessoa ?? "") ?? t.pessoa;
    const input = tituloInput.safeParse({
      natureza: t.natureza,
      descricao: t.descricao,
      valor: t.valor,
      vencimento: t.vencimento,
      competencia: t.competencia,
      pessoa: pessoa && gravadas.has(pessoa) ? pessoa : undefined,
      documento: t.documento?.slice(0, 60),
    });
    if (!input.success) {
      falhas.push(
        `${t.descricao}: ${input.error.issues[0]?.message ?? "dados inválidos"}`,
      );
      continue;
    }
    const r = await tentar(t.descricao, (tx) =>
      gravarTitulo(
        { ...c, tx },
        { ...input.data, externoId: t.externoId },
        { erp },
      ),
    );
    if (r) gravados++;
  }
  return { pessoas: gravadas.size, titulos: gravados, cancelados, falhas };
}

/**
 * Sends back the payments made in Konto since the cursor, for títulos that
 * came from this ERP. A refused payment is logged and does not hold the rest.
 */
async function devolver(
  row: Conexao,
  baixar: NonNullable<ReturnType<typeof adaptadorDe>["baixar"]>,
  registrar: (
    op: string,
    ok: boolean,
    ext: string | null,
    erro?: string | null,
  ) => Promise<unknown>,
) {
  let cursor = row.cursorBaixas;
  let enviadas = 0;
  const falhas: string[] = [];
  for (let p = 0; p < 10; p++) {
    const pagina = await withTenant(row.organizationId, (tx) =>
      titulosDesde(tx, cursor, 100),
    );
    for (const t of pagina.itens) {
      if (
        t.status !== "pago" ||
        !t.pagoEm ||
        !t.externoId?.startsWith(`${row.erp}:`)
      )
        continue;
      try {
        await baixar({
          id: t.id,
          externoId: t.externoId,
          natureza: t.natureza,
          valor: t.valor,
          data: t.pagoEm,
        });
        enviadas++;
        await registrar(`erp:${row.erp}:baixa`, true, t.externoId);
      } catch (e) {
        const erro = mensagem(e);
        falhas.push(`baixa de ${t.descricao}: ${erro}`);
        await registrar(`erp:${row.erp}:baixa`, false, t.externoId, erro);
      }
    }
    cursor = pagina.proximo;
    if (pagina.itens.length < 100) break;
  }
  return { enviadas, falhas, cursor };
}

export { nomesErp };
