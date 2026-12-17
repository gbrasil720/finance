import crypto from "node:crypto";
import { cifrar, decifrar } from "@gestor-financeiro/auth/cofre";
import {
  confirmacaoDaEmpresa,
  confirmarEmpresa,
} from "@gestor-financeiro/auth/confirmacao";
import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { planoDaEmpresa } from "@gestor-financeiro/auth/plano-empresa";
import type { Situacao } from "@gestor-financeiro/auth/planos";
import { db } from "@gestor-financeiro/db";
import { member, organization } from "@gestor-financeiro/db/schema/auth";
import {
  centroCusto,
  conta,
  pessoa,
} from "@gestor-financeiro/db/schema/cadastros";
import { documentoFiscal } from "@gestor-financeiro/db/schema/fiscal";
import {
  erpConexao,
  integracaoLog,
} from "@gestor-financeiro/db/schema/integracao";
import { retencao, titulo } from "@gestor-financeiro/db/schema/pagar";
import { recordAudit, type Tx, withTenant } from "@gestor-financeiro/db/tenant";
import { env } from "@gestor-financeiro/env/server";
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { pessoaInput } from "../../cadastros";
import { importarUm } from "../../fiscal";
import { gravarPessoa, gravarTitulo, tituloInput } from "../api";
import { pedir } from "../webhooks";
import {
  adaptador,
  type Credenciais,
  contaDe,
  type Erp,
  nomesErp,
} from "./adaptadores";
import { devolverBaixas } from "./baixas";
import { blingToken, type CredBling } from "./bling";
import {
  type Adaptador,
  ErroErp,
  type Http,
  MAX_PAGINAS,
  type PessoaErp,
  type TituloErp,
} from "./tipos";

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

const MUDOU =
  "A conexão com o ERP mudou durante a sincronização; a próxima usa a nova.";

/**
 * Only while the Bling link this callback came from is the latest one:
 * every new link sets a new oauthExpiraEm (versao is the installed
 * credentials', and also guards against a reconnect).
 */
const mesmoLink = (row: Conexao) =>
  and(
    mesma(row),
    row.oauthExpiraEm
      ? eq(erpConexao.oauthExpiraEm, row.oauthExpiraEm)
      : isNull(erpConexao.oauthExpiraEm),
  );

/** Only while the connection is the one this run started with. */
const mesma = (row: Pick<Conexao, "id" | "versao">) =>
  and(eq(erpConexao.id, row.id), eq(erpConexao.versao, row.versao));

/**
 * Only while this run still holds its lease too: a run that outlived it
 * (another claimed the connection) has the same versao, and must not land
 * an older import, payments or tokens over the newer run's.
 */
const nossa = (row: Pick<Conexao, "id" | "versao" | "emExecucao">) =>
  and(
    mesma(row),
    row.emExecucao
      ? eq(erpConexao.emExecucao, row.emExecucao)
      : isNull(erpConexao.emExecucao),
  );

/**
 * Persists refreshed tokens right away (owner pool: runs outside a request),
 * unless the admin reconnected meanwhile or another run took over: never
 * over newer credentials.
 */
const salvarCred = (row: Conexao) => async (c: Credenciais) => {
  await db
    .update(erpConexao)
    .set({ credenciais: cifrarCred(row.organizationId, c) })
    .where(nossa(row));
};

/** ~10 minutes for the admin to authorize in Bling. */
export const VALIDADE_ESTADO = 10 * 60_000;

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
        gt(erpConexao.oauthExpiraEm, sql`now()`),
      ),
    )
    .returning();
  // Still an admin of that company (the role may have changed since).
  const vinculo =
    row &&
    (await db.query.member.findFirst({
      where: and(
        eq(member.organizationId, row.organizationId),
        eq(member.userId, usuario),
      ),
    }));
  if (vinculo && !hasPermission(vinculo.role, { organization: ["update"] })) {
    throw new ErroErp("Só administradores autorizam o Bling", "sessao");
  }
  if (row?.erp !== "bling" || !vinculo) {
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
    // The card shows why; the redirect only says it failed. Not over a
    // newer authorization (oauthExpiraEm moves with every new link).
    await db
      .update(erpConexao)
      .set({ ultimoErro: mensagem(e) })
      .where(mesmoLink(row));
    throw e;
  }
  await withTenant(row.organizationId, async (tx) => {
    const [instalada] = await tx
      .update(erpConexao)
      .set({
        credenciais: cifrarCred(row.organizationId, {
          ...c,
          erp: "bling",
        } as Credenciais),
        status: "conectada",
        ultimoErro: null,
        proximaEm: new Date(),
        versao: sql`${erpConexao.versao} + 1`,
      })
      // Reconnected, or a new link issued, while the code was being
      // swapped: the newer attempt wins and this one reports nothing.
      .where(mesmoLink(row))
      .returning({ id: erpConexao.id });
    if (!instalada) {
      throw new ErroErp(
        "Esta autorização foi substituída por uma mais nova.",
        "expirada",
      );
    }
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
export async function sincronizarErps(
  http: Http = transporte.http,
  /** Tests: only this company's connections (the database is shared). */
  soDe?: string,
) {
  const devidas = await db
    .update(erpConexao)
    .set({
      proximaEm: sql`now() + interval '15 minutes'`,
      // Milliseconds, as a JS Date holds it: the run releases its lease by
      // this exact value.
      emExecucao: sql`date_trunc('milliseconds', now())`,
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
              soDe ? eq(erpConexao.organizationId, soDe) : undefined,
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

/** Text read from the ERP in one sync run, all pages and calls together. */
// ponytail: under the 128 MB a Worker isolate has, parsing included.
const MAX_BYTES_SYNC = 32 * 1024 * 1024;

export async function sincronizarConexao(
  row: Conexao,
  http: Http = transporte.http,
) {
  const org = row.organizationId;
  // The run is over either way; its results only land on the same version
  // (a reconnection meanwhile keeps its own status and schedule).
  const fim = async (extra: Partial<Conexao>, ms: number) => {
    // Schedule and lease in one write: a "Sincronizar agora" accepted once
    // the lease is free is never overwritten by this run's schedule.
    const [feito] = await db
      .update(erpConexao)
      .set({ proximaEm: new Date(Date.now() + ms), ...extra, emExecucao: null })
      .where(nossa(row))
      .returning({ id: erpConexao.id });
    if (feito) return;
    // Reconnected meanwhile: only this run's lease is freed (one that
    // expired and was claimed by a newer run stays with that run).
    await db
      .update(erpConexao)
      .set({ emExecucao: null })
      .where(
        and(
          eq(erpConexao.id, row.id),
          row.emExecucao
            ? eq(erpConexao.emExecucao, row.emExecucao)
            : isNull(erpConexao.emExecucao),
        ),
      );
  };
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
    const plano = await planoDaEmpresa(org);
    if (!plano.recursos.includes("api") || plano.bloqueada) {
      return await fim({}, HORA);
    }
    // One import holds every page in memory: a server answering 10 MB
    // pages forever would exhaust it. Past the budget the sync fails.
    let lidos = 0;
    const a = adaptadorDe(row, async (url, init) => {
      const r = await http(url, init);
      lidos += r.texto.length;
      if (lidos > MAX_BYTES_SYNC)
        throw new ErroErp("O ERP respondeu dados demais numa sincronização");
      return r;
    });
    // No CNPJ on the company: every XML would be refused, so none is asked.
    const notas = plano.recursos.includes("fiscal") && !!(await cnpjDe(org));
    const dados = await a.importar({
      notas,
      ...(await jaTemos(org, row.erp, notas)),
    });
    // A confirmation hiccup (DB, audit, the ERP's call) never fails the sync.
    // Without the scope for NF-e it would never confirm: said as a warning.
    await confirmarPeloErp(row, a).catch((e: unknown) => {
      if (e instanceof ErroErp && e.codigo === "escopo")
        dados.avisos = [...new Set([...(dados.avisos ?? []), e.message])];
      else
        console.error(
          `[erp] confirmação da empresa ${row.organizationId} não verificada: ${e instanceof Error ? e.message : e}`,
        );
    });
    // What the ERP sent lands only if the connection is still this run's:
    // the share lock holds off a reconnect or disconnect until commit.
    const r = await withTenant(org, async (tx) => {
      const [ainda] = await tx
        .select({ id: erpConexao.id })
        .from(erpConexao)
        .where(nossa(row))
        .for("share");
      if (!ainda) throw new ErroErp(MUDOU);
      return gravar(
        { tx, organizationId: org, plano },
        row.erp as Erp,
        dados,
        contaDe(decifrarCred(row)),
      );
    });
    // Off (a beta connector not yet checked by the admin): import only.
    const b =
      a.baixar && row.baixasLigadas
        ? await devolverBaixas(
            { ...row, conta: contaDe(decifrarCred(row)) },
            a,
            (cursorBaixas) =>
              db.update(erpConexao).set({ cursorBaixas }).where(nossa(row)),
            registrar,
            // No new payment starts once the connection changed.
            async () =>
              !!(
                await db
                  .select({ id: erpConexao.id })
                  .from(erpConexao)
                  .where(nossa(row))
              ).length,
          )
        : { enviadas: 0, avisos: [] as string[] };
    const resumo = [
      `${r.pessoas} cadastros`,
      `${r.titulos} títulos`,
      r.cancelados ? `${r.cancelados} cancelados` : "",
      r.notas ? `${r.notas} notas` : "",
      r.outroCnpj ? `${r.outroCnpj} NF-e de outro CNPJ ignoradas` : "",
      b.enviadas ? `${b.enviadas} baixas enviadas` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const partes = [
      ...(dados.avisos ?? []),
      dados.truncados.length
        ? `Lista grande demais, lidas só as ${MAX_PAGINAS} primeiras páginas de: ${dados.truncados.join(", ")}`
        : "",
      r.falhas.length
        ? `${r.falhas.length} ${r.falhas.length === 1 ? "item não importado" : "itens não importados"}. Ex.: ${r.falhas[0]}`
        : "",
      b.avisos.length
        ? `${b.avisos.length} ${b.avisos.length === 1 ? "baixa pede atenção" : "baixas pedem atenção"}: ${b.avisos[0]}`
        : "",
    ].filter(Boolean);
    const erro = partes.length ? partes.join(" · ").slice(0, 500) : null;
    await registrar(`erp:${row.erp}`, !erro, resumo, erro);
    await fim(
      {
        status: "conectada",
        ultimaSincronizacao: new Date(),
        ultimoResumo: resumo,
        ultimoErro: erro,
      },
      INTERVALO,
    );
  } catch (e) {
    const erro = mensagem(e);
    // The lease is released even when the log cannot be written.
    await registrar(`erp:${row.erp}`, false, null, erro).catch(() => {});
    // Revoked: no retries until an admin authorizes again (the scheduler
    // skips pending connections); unsent payments wait for that sync.
    const reconectar = e instanceof ErroErp && e.codigo === "reconectar";
    await fim(
      { status: reconectar ? "pendente" : "erro", ultimoErro: erro },
      HORA / 2,
    );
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
  dados: {
    pessoas: PessoaErp[];
    titulos: TituloErp[];
    notas?: string[];
    canceladas?: string[];
  },
  /** contaDe() of the credentials that listed them. */
  conta: string,
) {
  // ERP JSON is not typed: a number where text is expected (Omie's
  // numero_documento: 123) must not throw on .slice and roll back the run.
  const texto = (v: unknown) =>
    v === null || v === undefined || v === "" ? undefined : String(v);
  const pessoas = dados.pessoas.map((p) => ({
    ...p,
    nome: texto(p.nome) ?? "",
    documento: texto(p.documento),
    email: texto(p.email),
    telefone: texto(p.telefone),
  }));
  const titulos = dados.titulos.map((t) => ({
    ...t,
    descricao: texto(t.descricao) ?? "",
    documento: texto(t.documento),
  }));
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
  // The id already saved stays the cadastro, whatever order the ERP lists
  // them in: the other id of the same document points to it.
  const salvas = new Set(
    pessoas.length
      ? (
          await c.tx
            .select({ ext: pessoa.externoId })
            .from(pessoa)
            .where(
              inArray(
                pessoa.externoId,
                pessoas.map((p) => p.externoId),
              ),
            )
        ).map((r) => r.ext)
      : [],
  );
  const ordem = [...pessoas].sort(
    (a, b) => Number(salvas.has(b.externoId)) - Number(salvas.has(a.externoId)),
  );
  const porDocumento = new Map<string, PessoaErp>();
  const apelido = new Map<string, string>();
  const unicas: PessoaErp[] = [];
  for (const p0 of ordem) {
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
      // The saved ID stays; a blank name takes the duplicate's.
      if (!ja.nome?.trim() && p.nome?.trim()) ja.nome = p.nome;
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
      gravarPessoa({ ...c, tx }, p.externoId, ok, erp),
    );
    if (r) gravadas.add(p.externoId);
  }

  const locais = new Map(
    (
      await c.tx
        .select({
          id: titulo.id,
          externoId: titulo.externoId,
          descricao: titulo.descricao,
          pagoEm: titulo.pagoEm,
          canceladoEm: titulo.canceladoEm,
          erpConta: titulo.erpConta,
          centroCustoId: titulo.centroCustoId,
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
  // With withholdings Konto keeps the net amount and the guides: the ERP's
  // gross value would only conflict on every sync.
  const comRetencao = new Set(
    (
      await c.tx
        .selectDistinct({ id: retencao.tituloId })
        .from(retencao)
        .where(
          inArray(
            retencao.tituloId,
            [...locais.values()].map((t) => t.id),
          ),
        )
    ).map((r) => r.id),
  );
  // Only títulos about to be written are classified: a skipped one (paid,
  // cancelled, another account, cost centre already chosen) must not bring
  // back a cost centre the company deleted.
  const { contas, centros, semCategoria } = await classificacao(
    c,
    titulos.filter((t) => {
      const local = locais.get(t.externoId);
      return (
        t.situacao === "aberto" &&
        !(local?.erpConta && local.erpConta !== conta) &&
        !(local && (local.pagoEm || local.canceladoEm)) &&
        !(local && comRetencao.has(local.id))
      );
    }),
    (t) => !locais.get(t.externoId)?.centroCustoId,
  );
  let gravados = 0;
  let cancelados = 0;
  let deOutraConta = 0;
  for (const t of titulos) {
    const local = locais.get(t.externoId);
    // The same id in the account connected before is another document:
    // neither updated nor cancelled from this one.
    if (local?.erpConta && local.erpConta !== conta) {
      deOutraConta++;
      continue;
    }
    // Settled or cancelled in Konto: Konto has the last word.
    if (local && (local.pagoEm || local.canceladoEm)) continue;
    if (local && comRetencao.has(local.id)) continue;
    if (t.situacao === "cancelado") {
      if (!local) continue;
      const ok = await tentar(t.descricao, async (tx) => {
        // Read again under the row lock: Konto may have paid it, or added
        // withholdings, since the list above was read.
        const [agora] = await tx
          .select({ pagoEm: titulo.pagoEm, canceladoEm: titulo.canceladoEm })
          .from(titulo)
          .where(eq(titulo.id, local.id))
          .for("update");
        if (!agora || agora.pagoEm || agora.canceladoEm) return false;
        const [retida] = await tx
          .select({ id: retencao.id })
          .from(retencao)
          .where(eq(retencao.tituloId, local.id))
          .limit(1);
        if (retida) return false;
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
      conta: contas.get(normal(t.categoria)),
      centroCusto: centros.get(normal(t.centroCusto)),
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
        {
          parcial: true,
          importado: { erp, conta },
          // Read under the título's lock, not from the earlier read: an
          // edit made meanwhile is neither reverted nor taken as a change.
          descricaoProvisoria: t.descricaoProvisoria,
          soPreencher: true,
        },
      ),
    );
    if (r) gravados++;
  }
  if (deOutraConta)
    falhas.push(
      `${deOutraConta} títulos com o mesmo id de outra conta do ERP conectada antes: mantidos como estavam`,
    );
  if (semCategoria.length)
    falhas.push(
      `${semCategoria.length} ${semCategoria.length === 1 ? "categoria do ERP sem conta" : "categorias do ERP sem conta"} de mesmo nome no plano de contas (ex.: ${semCategoria[0]}): títulos ficaram sem categoria`,
    );
  const nf = await gravarNotas(c, erp, dados.notas ?? [], falhas);
  return {
    pessoas: gravadas.size,
    titulos: gravados,
    cancelados,
    notas: nf.n + (await cancelarNotas(c, erp, dados.canceladas ?? [])),
    outroCnpj: nf.outroCnpj,
    falhas,
  };
}

/**
 * What the ERP need not send again: this connector's títulos already
 * categorized or closed in Konto, and the NF-e keys of the last months.
 */
async function jaTemos(org: string, erp: string, notas: boolean) {
  return withTenant(org, async (tx) => ({
    pular: new Set(
      (
        await tx
          .select({ ext: titulo.externoId })
          .from(titulo)
          .where(
            and(
              eq(titulo.erpOrigem, erp),
              or(
                isNotNull(titulo.contaId),
                isNotNull(titulo.pagoEm),
                isNotNull(titulo.canceladoEm),
              ),
            ),
          )
      ).map((t) => t.ext as string),
    ),
    chaves: new Set(
      notas
        ? (
            await tx
              .select({ chave: documentoFiscal.chave })
              .from(documentoFiscal)
              .where(gte(documentoFiscal.emissao, sql`current_date - 120`))
          ).map((d) => d.chave)
        : [],
    ),
  }));
}

/**
 * NF-e the ERP reports cancelled, by key. Only notes that ERP brought:
 * an uploaded XML waits for its own cancellation event.
 */
async function cancelarNotas(c: Escrita, erp: Erp, chaves: string[]) {
  if (!chaves.length || !c.plano.recursos.includes("fiscal")) return 0;
  const r = await c.tx
    .update(documentoFiscal)
    .set({ canceladaEm: new Date() })
    .where(
      and(
        inArray(documentoFiscal.chave, chaves),
        eq(documentoFiscal.origem, erp),
        isNull(documentoFiscal.canceladaEm),
      ),
    )
    .returning({ id: documentoFiscal.id });
  return r.length;
}

/** Lower case, no accents or extra spaces: "Água  e Luz" = "agua e luz". */
const normal = (s?: string) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * The ERP's categories and cost centres, as Konto's. A category goes to the
 * active plano de contas account with the same name; none, or more than one
 * (ambiguous), leaves the título without category and is reported.
 * ponytail: by name only; a per-company mapping screen if names diverge.
 * Cost centres are just names in Konto: a missing one is created.
 */
async function classificacao(
  { tx, organizationId }: Escrita,
  titulos: TituloErp[],
  semCentro: (t: TituloErp) => boolean,
) {
  const porNome = new Map<string, string[]>();
  for (const k of await tx
    .select({ codigo: conta.codigo, nome: conta.nome })
    .from(conta)
    .where(eq(conta.ativo, true))) {
    porNome.set(normal(k.nome), [
      ...(porNome.get(normal(k.nome)) ?? []),
      k.codigo,
    ]);
  }
  const contas = new Map<string, string>();
  const semCategoria = new Set<string>();
  for (const t of titulos) {
    const n = normal(t.categoria);
    if (!n || contas.has(n)) continue;
    const achadas = porNome.get(n) ?? [];
    if (achadas.length === 1) contas.set(n, achadas[0] as string);
    else semCategoria.add((t.categoria as string).trim());
  }

  const nomes = new Map<string, string>();
  for (const t of titulos.filter(semCentro)) {
    const nome = t.centroCusto?.replace(/\s+/g, " ").trim().slice(0, 200);
    if (nome) nomes.set(normal(nome), nome);
  }
  const existentes = nomes.size
    ? await tx
        .select({ nome: centroCusto.nome, ativo: centroCusto.ativo })
        .from(centroCusto)
    : [];
  const ja = new Map(existentes.map((x) => [normal(x.nome), x]));
  const novos = [...nomes].filter(([n]) => !ja.has(n)).map(([, nome]) => nome);
  if (novos.length) {
    await tx
      .insert(centroCusto)
      .values(novos.map((nome) => ({ organizationId, nome })))
      .onConflictDoNothing();
  }
  const centros = new Map<string, string>();
  for (const [n, nome] of nomes) {
    const e = ja.get(n);
    // Deactivated in Konto: the company chose not to use it.
    if (e && !e.ativo) continue;
    centros.set(n, e?.nome ?? nome);
  }
  return { contas, centros, semCategoria: [...semCategoria] };
}

/**
 * NF-e XML from the ERP, through the fiscal import (same rules as an upload:
 * a note already there is skipped, one of another company refused). Only
 * with the fiscal add-on; each file in its own savepoint.
 */
async function gravarNotas(
  c: Escrita,
  erp: Erp,
  xmls: string[],
  falhas: string[],
) {
  let n = 0;
  let outroCnpj = 0;
  if (!xmls.length || !c.plano.recursos.includes("fiscal"))
    return { n, outroCnpj };
  const cnpj = await cnpjDe(c.organizationId);
  if (!cnpj) return { n, outroCnpj };
  const empresa = { cnpj };
  // Cancellation events after the notes they cancel.
  const ordem = [...xmls].sort(
    (a, b) =>
      Number(/<procEventoNFe/.test(a)) - Number(/<procEventoNFe/.test(b)),
  );
  for (const xml of ordem) {
    try {
      const r = await c.tx.transaction((tx) =>
        importarUm({ tx, organizationId: c.organizationId, empresa }, xml, erp),
      );
      if (r.situacao === "importada" || r.situacao === "cancelada") n++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Another CNPJ (a branch, say) comes back every sync: counted in the
      // summary, never a failure that keeps the connection in error.
      if (/não é desta empresa/.test(msg)) outroCnpj++;
      else falhas.push(`NF-e: ${msg}`.slice(0, 200));
    }
  }
  return { n, outroCnpj };
}

/**
 * The ERP account sent SEFAZ a NF-e issued by the company's CNPJ: the
 * company is confirmed. The caller keeps its errors out of the sync.
 */
async function confirmarPeloErp(row: Conexao, a: Adaptador) {
  const org = row.organizationId;
  if (!a.emitiuNota || (await confirmacaoDaEmpresa(org))) return;
  const cnpj = await cnpjDe(org);
  if (!cnpj || !(await a.emitiuNota(cnpj))) return;
  if (await confirmarEmpresa(org, cnpj, "erp", row.criadoPor))
    await withTenant(org, (tx) =>
      recordAudit(tx, {
        organizationId: org,
        userId: row.criadoPor,
        action: "confirmar",
        entity: "empresa",
        entityId: org,
        data: { metodo: "erp", erp: row.erp, cnpj },
      }),
    );
}

/** The company row is not a tenant table: read with the owner pool. */
async function cnpjDe(org: string) {
  const [o] = await db
    .select({ cnpj: organization.cnpj })
    .from(organization)
    .where(eq(organization.id, org));
  return o?.cnpj ?? null;
}

export { nomesErp };
