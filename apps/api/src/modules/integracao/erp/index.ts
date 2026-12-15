import { db } from "@gestor-financeiro/db";
import { falhaDeRede } from "@gestor-financeiro/db/erros";
import { erpBaixa, erpConexao } from "@gestor-financeiro/db/schema/integracao";
import { withTenant } from "@gestor-financeiro/db/tenant";
import { env } from "@gestor-financeiro/env/server";
import { ORPCError } from "@orpc/server";
import { and, eq, isNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { can, exige, orgSemTransacao, permitir } from "../../../index";
import { log } from "../../helpers";
import {
  type Credenciais,
  credenciaisInput,
  ehBeta,
  erps,
  erpsBeta,
  finalDe,
  nomesErp,
  recebeBaixas,
} from "./adaptadores";
import { aConferir } from "./baixas";
import { blingAutorizacao } from "./bling";
import {
  adaptadorDe,
  cifrarCred,
  decifrarCred,
  mensagem,
  novoEstado,
  VALIDADE_ESTADO,
} from "./sincronizar";
import { ErroErp } from "./tipos";

// Connecting an ERP lets it write company data: admins only, with audit.
const admin = can({ organization: ["update"] }).use(exige("api"));
// Seeing and disconnecting stay possible in read-only mode.
const adminLeitura = can(
  { organization: ["update"] },
  { mesmoBloqueada: true },
);

const erpInput = z.object({ erp: z.enum(erps) });

export const callbackBling = () =>
  `${env.BETTER_AUTH_URL}/api/erp/bling/callback`;

const semChave = () => {
  if (!(process.env.ERP_CRED_KEY ?? env.ERP_CRED_KEY)) {
    throw new ORPCError("PRECONDITION_FAILED", {
      message:
        "Conectores de ERP desligados neste servidor (falta ERP_CRED_KEY)",
    });
  }
};

/** One row per ERP the company has connected; credentials never leave. */
const listar = adminLeitura.handler(async ({ context }) => {
  const rows = await context.tx.select().from(erpConexao);
  const conferir = new Map(
    await Promise.all(
      rows.map(
        async (r) => [r.erp, await aConferir(context.tx, r.erp)] as const,
      ),
    ),
  );
  return {
    callbackBling: callbackBling(),
    conexoes: rows.map((r) => {
      let baixas = false;
      try {
        baixas = recebeBaixas(decifrarCred(r));
      } catch {}
      return {
        id: r.id,
        erp: r.erp as (typeof erps)[number],
        nome: nomesErp[r.erp as (typeof erps)[number]],
        status: r.status as "pendente" | "conectada" | "erro",
        final: r.final,
        // What the admin is looking at: ligarBaixas is bound to it.
        versao: r.versao,
        recebeBaixas: baixas && r.baixasLigadas,
        // Beta connector still in import-only mode: the admin turns payments on.
        baixasAguardando: baixas && !r.baixasLigadas,
        sincronizando:
          !!r.emExecucao ||
          (r.status !== "pendente" && r.proximaEm <= new Date()),
        proximaEm: r.proximaEm,
        ultimaSincronizacao: r.ultimaSincronizacao,
        ultimoResumo: r.ultimoResumo,
        ultimoErro: r.ultimoErro,
        // Old payments to undo in the ERP by hand, then confirm here.
        aConferir: conferir.get(r.erp) ?? [],
        createdAt: r.createdAt,
      };
    }),
  };
});

/**
 * Saves the company's credentials (replacing earlier ones for that ERP).
 * Omie, Protheus and SAP are tested first and refused if the ERP refuses
 * them; Bling returns the URL where the admin authorizes Konto.
 */
// No transaction while the ERP is tested: a slow server (up to 30 s a
// request) would hold a pool client for every call made meanwhile.
const conectar = orgSemTransacao
  .use(permitir({ organization: ["update"] }))
  .use(exige("api"))
  .input(credenciaisInput)
  .handler(async ({ context, input }) => {
    semChave();
    const org = context.organizationId;
    const bling = input.erp === "bling";
    if (!bling) {
      try {
        await adaptadorDe({
          organizationId: org,
          erp: input.erp,
          credenciais: cifrarCred(org, input),
        } as never).testar();
      } catch (e) {
        // Down or unreachable proves nothing about the credentials.
        if (e instanceof ErroErp ? e.incerto : falhaDeRede(e)) {
          throw new ORPCError("SERVICE_UNAVAILABLE", {
            message: `O ${nomesErp[input.erp]} não respondeu. Tente conectar de novo em alguns minutos.`,
            cause: e,
          });
        }
        throw new ORPCError("BAD_REQUEST", { message: mensagem(e) });
      }
    }
    const estado = bling ? novoEstado() : null;
    const valores = {
      credenciais: cifrarCred(org, input as Credenciais),
      final: finalDe(input),
      status: bling ? "pendente" : "conectada",
      oauthEstado: estado?.hash ?? null,
      oauthExpiraEm: estado ? new Date(Date.now() + VALIDADE_ESTADO) : null,
      ultimoErro: null,
      proximaEm: new Date(),
      // Beta: every (re)connection starts import-only; the admin checks
      // what came in before payments go back.
      baixasLigadas: !ehBeta(input.erp),
      // Nothing imported with these credentials yet: the beta switch waits
      // for their first sync.
      ultimaSincronizacao: null,
      ultimoResumo: null,
    };
    const row = await withTenant(org, async (tx) => {
      const [row] = await tx
        .insert(erpConexao)
        .values({
          ...valores,
          organizationId: org,
          erp: input.erp,
          criadoPor: context.session.user.id,
          // Payments already made before connecting are not sent back.
          cursorBaixas: `${new Date().toISOString()}_00000000-0000-0000-0000-000000000000`,
        })
        .onConflictDoUpdate({
          target: [erpConexao.organizationId, erpConexao.erp],
          // A sync still running with the old credentials must not land.
          set: {
            ...valores,
            criadoPor: context.session.user.id,
            versao: sql`${erpConexao.versao} + 1`,
          },
        })
        .returning({ id: erpConexao.id });
      await log({ ...context, tx }, "conectar", "erp", row?.id as string, {
        erp: input.erp,
        final: valores.final,
      });
      return row;
    });
    return {
      id: row?.id as string,
      autorizarUrl:
        bling && estado
          ? blingAutorizacao(input.clientId, estado.estado)
          : null,
    };
  });

const achar = async (
  tx: Parameters<Parameters<typeof admin.handler>[0]>[0]["context"]["tx"],
  erp: string,
) => {
  const [row] = await tx
    .select()
    .from(erpConexao)
    .where(eq(erpConexao.erp, erp));
  if (!row) throw new ORPCError("NOT_FOUND", { message: "ERP não conectado" });
  return row;
};

/** New authorization link for a Bling connection (expired or revoked). */
const autorizarBling = admin.handler(async ({ context }) => {
  semChave();
  const row = await achar(context.tx, "bling");
  const c = decifrarCred(row);
  if (c.erp !== "bling") throw new ORPCError("BAD_REQUEST");
  const estado = novoEstado();
  const [nova] = await context.tx
    .update(erpConexao)
    .set({
      oauthEstado: estado.hash,
      oauthExpiraEm: new Date(Date.now() + VALIDADE_ESTADO),
      // A new attempt (oauthExpiraEm tells it apart): a callback from an
      // older link already in flight writes nothing. versao stays: tokens
      // a sync refreshes meanwhile are still saved.
      criadoPor: context.session.user.id,
    })
    // The credentials the link was built from: reconnected meanwhile, the
    // link would carry an old client id.
    .where(and(eq(erpConexao.id, row.id), eq(erpConexao.versao, row.versao)))
    .returning({ id: erpConexao.id });
  if (!nova) {
    throw new ORPCError("CONFLICT", {
      message: "A conexão com o Bling mudou. Atualize a página.",
    });
  }
  return { autorizarUrl: blingAutorizacao(c.clientId, estado.estado) };
});

/**
 * One cheap call to the ERP with the saved credentials. No tenant
 * transaction around it: the ERP may take its time, and a pool client held
 * meanwhile (with the test's own lease and token writes needing others)
 * could starve the pool.
 */
const testar = orgSemTransacao
  .use(permitir({ organization: ["update"] }))
  .use(exige("api"))
  .input(erpInput)
  .handler(async ({ context, input }) => {
    semChave();
    const row = await withTenant(context.organizationId, (tx) =>
      achar(tx, input.erp),
    );
    if (row.status === "pendente") {
      return { ok: false, mensagem: "Falta autorizar o Konto no Bling" };
    }
    // The test may refresh Bling's tokens: never next to a sync, or both
    // spend the same refresh token and Bling revokes the authorization. It
    // takes the sync's lease for the call (committed, so the scheduler sees
    // it) and reads the credentials again under it.
    const [lease] = await db
      .update(erpConexao)
      .set({ emExecucao: sql`date_trunc('milliseconds', now())` })
      .where(
        and(
          eq(erpConexao.id, row.id),
          or(
            isNull(erpConexao.emExecucao),
            lt(erpConexao.emExecucao, sql`now() - interval '2 hours'`),
          ),
        ),
      )
      .returning();
    if (!lease?.emExecucao) {
      return {
        ok: false,
        mensagem:
          "Uma sincronização está em andamento. Teste de novo quando ela terminar.",
      };
    }
    try {
      return { ok: true, mensagem: await adaptadorDe(lease).testar() };
    } catch (e) {
      return { ok: false, mensagem: mensagem(e) };
    } finally {
      await db
        .update(erpConexao)
        .set({ emExecucao: null })
        .where(
          and(
            eq(erpConexao.id, row.id),
            eq(erpConexao.emExecucao, lease.emExecucao),
          ),
        );
    }
  });

/** Queues a sync now; the server picks it up within about 30 seconds. */
const sincronizar = admin
  .input(erpInput)
  .handler(async ({ context, input }) => {
    // Without the key the server runs no syncs: nothing would pick it up.
    semChave();
    const row = await achar(context.tx, input.erp);
    // Decided by the update itself, not by the read above: a run going on
    // now (it would overwrite this with its own schedule) or one that just
    // set the connection to pendente (the scheduler skips it) would drop
    // the request after it was acknowledged.
    const [pedido] = await context.tx
      .update(erpConexao)
      .set({ proximaEm: new Date() })
      .where(
        and(
          eq(erpConexao.id, row.id),
          ne(erpConexao.status, "pendente"),
          or(
            isNull(erpConexao.emExecucao),
            lt(erpConexao.emExecucao, sql`now() - interval '2 hours'`),
          ),
        ),
      )
      .returning({ id: erpConexao.id });
    if (!pedido) {
      const [agora] = await context.tx
        .select({ status: erpConexao.status })
        .from(erpConexao)
        .where(eq(erpConexao.id, row.id));
      if (agora?.status === "pendente") {
        throw new ORPCError("BAD_REQUEST", {
          message: "Autorize o Konto no Bling antes de sincronizar",
        });
      }
      throw new ORPCError("CONFLICT", {
        message:
          "Uma sincronização está em andamento. Peça outra quando ela terminar.",
      });
    }
    await log(context, "sincronizar", "erp", row.id, { erp: input.erp });
    return { ok: true };
  });

/**
 * Beta connectors: turns on payments back to the ERP once the admin has
 * checked the first import. Payments made since the connection go next sync.
 */
const ligarBaixas = admin
  .input(
    z.object({
      erp: z.enum(erpsBeta),
      // The connection the admin reviewed: a replacement (disconnected and
      // connected again, versao back to 0) is another one.
      id: z.string(),
      versao: z.number().int(),
    }),
  )
  .handler(async ({ context, input }) => {
    const row = await achar(context.tx, input.erp);
    // Reconnected after the admin looked: what they checked is not what
    // these credentials import.
    if (row.id !== input.id || row.versao !== input.versao) {
      throw new ORPCError("CONFLICT", {
        message:
          "A conexão mudou depois que você conferiu a importação. Confira de novo antes de ligar o envio de baixas.",
      });
    }
    if (!recebeBaixas(decifrarCred(row))) {
      throw new ORPCError("BAD_REQUEST", {
        message:
          input.erp === "sap"
            ? "Informe a conta para baixas nas credenciais do SAP antes de ligar o envio."
            : `O ${nomesErp[input.erp]} não recebe baixas do Konto.`,
      });
    }
    if (!row.ultimaSincronizacao) {
      throw new ORPCError("BAD_REQUEST", {
        message:
          "Aguarde a primeira sincronização e confira o que foi importado antes de ligar o envio de baixas.",
      });
    }
    const [ligada] = await context.tx
      .update(erpConexao)
      .set({ baixasLigadas: true, proximaEm: new Date() })
      .where(
        and(
          eq(erpConexao.id, input.id),
          eq(erpConexao.versao, input.versao),
          eq(erpConexao.baixasLigadas, false),
        ),
      )
      .returning({ id: erpConexao.id });
    if (ligada) {
      await log(context, "ligar_baixas", "erp", row.id, {
        erp: input.erp,
        resumo: row.ultimoResumo,
      });
      return { ok: true };
    }
    // Nothing changed: fine only if it is this connection, already on.
    const [agora] = await context.tx
      .select({ baixasLigadas: erpConexao.baixasLigadas })
      .from(erpConexao)
      .where(
        and(eq(erpConexao.id, input.id), eq(erpConexao.versao, input.versao)),
      );
    if (!agora?.baixasLigadas) {
      throw new ORPCError("CONFLICT", {
        message:
          "A conexão mudou depois que você conferiu a importação. Confira de novo antes de ligar o envio de baixas.",
      });
    }
    return { ok: true };
  });

/**
 * The admin undid, in the ERP, an old payment no sync could reverse (not
 * found under Konto's code, or refused): the título's current payment goes
 * on the next sync. Only payments Konto no longer wants are accepted.
 */
const confirmarEstorno = admin
  .input(z.object({ erp: z.enum(erps), id: z.string() }))
  .handler(async ({ context, input }) => {
    const [m] = await aConferir(context.tx, input.erp, input.id);
    if (!m) {
      throw new ORPCError("CONFLICT", {
        message:
          "Esta baixa já não está pendente de conferência. Atualize a página.",
      });
    }
    await context.tx
      .update(erpBaixa)
      .set({ status: "estorno_manual", erro: null, atualizadoEm: new Date() })
      .where(eq(erpBaixa.id, m.id));
    const [row] = await context.tx
      .update(erpConexao)
      .set({ proximaEm: new Date() })
      .where(eq(erpConexao.erp, input.erp))
      .returning({ id: erpConexao.id });
    await log(context, "confirmar_estorno", "erp", row?.id ?? m.id, {
      erp: input.erp,
      titulo: m.tituloId,
      pagoEm: m.pagoEm,
      valor: m.valor,
    });
    return { ok: true };
  });

/** Deletes the connection and its credentials. Imported data stays. */
const desconectar = adminLeitura
  .input(erpInput)
  .handler(async ({ context, input }) => {
    const [row] = await context.tx
      .delete(erpConexao)
      .where(and(eq(erpConexao.erp, input.erp)))
      .returning({ id: erpConexao.id });
    if (!row)
      throw new ORPCError("NOT_FOUND", { message: "ERP não conectado" });
    await log(context, "desconectar", "erp", row.id, { erp: input.erp });
    return { ok: true };
  });

export const erpModule = {
  listar,
  conectar,
  autorizarBling,
  testar,
  sincronizar,
  ligarBaixas,
  confirmarEstorno,
  desconectar,
};
