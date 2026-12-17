import crypto from "node:crypto";
import { confirmarEmpresa } from "@gestor-financeiro/auth/confirmacao";
import { type PlanoId, planoIds } from "@gestor-financeiro/auth/planos";
import { db } from "@gestor-financeiro/db";
import {
  abacatePayAssinaturaEncerrada,
  abacatePayWebhookEvent,
  assinatura,
} from "@gestor-financeiro/db/schema/abacatepay";
import { audit } from "@gestor-financeiro/db/tenant";
import { env } from "@gestor-financeiro/env/server";
import { eq, sql } from "drizzle-orm";

const API = "https://api.abacatepay.com/v2";

/**
 * End of the paid month that started at `inicio` (the provider's own
 * timestamp for the charge, not the delivery time). Jan 31 + 1 month = Feb 28.
 * ponytail: the webhook has no period end; switch to GET /subscriptions/get
 * currentPeriodEnd once a real key confirms the field exists.
 */
export function fimDoMes(inicio: Date) {
  const d = new Date(inicio);
  const dia = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const ultimo = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(dia, ultimo));
  return d;
}

export const produtos: Record<PlanoId, string | undefined> = {
  essencial: env.ABACATEPAY_PRODUTO_ESSENCIAL,
  profissional: env.ABACATEPAY_PRODUTO_PROFISSIONAL,
  empresarial: env.ABACATEPAY_PRODUTO_EMPRESARIAL,
};
export const produtoFiscal = env.ABACATEPAY_PRODUTO_FISCAL;

async function abacatepay<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.ABACATEPAY_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    // Runs inside the request's transaction: never hold it for long.
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: T;
    success?: boolean;
    error?: string | null;
  };
  if (!res.ok || !json.success || !json.data) {
    throw new Error(json.error ?? `AbacatePay respondeu ${res.status}`);
  }
  return json.data;
}

/**
 * Hosted checkout for a monthly plan. The externalId carries the company and
 * plan back in every webhook; the nonce makes each attempt a new checkout
 * (AbacatePay returns the existing one for a repeated externalId).
 *
 * With a CNPJ, the customer is the company (taxId = CNPJ, the CNPJ also at
 * the end of the externalId) and Pix is offered: a Pix paid from that same
 * CNPJ confirms the company (confirmarPorPix). No ensureSameTaxId: a MEI
 * owner may pay from a personal account, which only confirms nothing.
 */
export async function checkoutAssinatura(
  organizationId: string,
  plano: PlanoId | "fiscal",
  produto: string,
  cliente?: { email: string; nome: string; cnpj: string | null },
) {
  const customerId = cliente?.cnpj
    ? await abacatepay<{ id: string }>("/customers/create", {
        email: cliente.email,
        name: cliente.nome,
        taxId: cliente.cnpj,
      }).then(
        (c) => c.id,
        // The payment matters more than the confirmation it may bring.
        () => undefined,
      )
    : undefined;
  const checkout = await abacatepay<{ url: string }>("/subscriptions/create", {
    items: [{ id: produto, quantity: 1 }],
    externalId: `${organizationId}.${plano}.${crypto.randomUUID()}${customerId ? `.${cliente?.cnpj}` : ""}`,
    returnUrl: env.ABACATEPAY_RETURN_URL,
    completionUrl: env.ABACATEPAY_COMPLETION_URL,
    ...(customerId ? { customerId, methods: ["CARD", "PIX"] } : {}),
  });
  return checkout.url;
}

/**
 * A paid Pix whose payer is the customer itself (AbacatePay's
 * payerInformation.PIX.isSameAsCustomer) confirms the company, when the
 * customer was the company's CNPJ (the externalId's 4th part) and that is
 * still its CNPJ. Called after the webhook's signature check.
 */
export async function confirmarPorPix(e: EventoPix) {
  if (
    !e.event ||
    !["checkout.completed", "transparent.completed"].includes(e.event) ||
    e.data?.payerInformation?.PIX?.isSameAsCustomer !== true
  )
    return "ignorado";
  const externalId =
    e.data.checkout?.externalId ??
    e.data.transparent?.externalId ??
    e.data.externalId ??
    "";
  const [organizationId, , , cnpj] = externalId.split(".");
  const taxId = e.data.customer?.taxId?.replace(/\D/g, "");
  if (!organizationId || !cnpj || !/^\d{14}$/.test(cnpj)) return "ignorado";
  // When the event shows the customer's document, it must be that CNPJ.
  if (taxId && taxId.length === 14 && taxId !== cnpj) return "ignorado";
  if (!(await confirmarEmpresa(organizationId, cnpj, "pix", null)))
    return "ignorado";
  await audit({
    organizationId,
    userId: null,
    action: "confirmar",
    entity: "empresa",
    entityId: organizationId,
    data: { metodo: "pix", cnpj, evento: e.id ?? null },
  });
  return "confirmada";
}

export type EventoPix = {
  id?: string;
  event?: string;
  data?: {
    externalId?: string;
    checkout?: { externalId?: string };
    transparent?: { externalId?: string };
    customer?: { taxId?: string };
    payerInformation?: { PIX?: { isSameAsCustomer?: boolean } };
  };
};

/** Customer portal: payments, card change and cancellation. */
export async function portalCliente(customerId: string, checkoutId: string) {
  const portal = await abacatepay<{ url: string }>("/customer-portal/create", {
    customerId,
    checkoutId,
  });
  return portal.url;
}

const igual = (a: string, b: string) => {
  const h = (s: string) => crypto.createHash("sha256").update(s).digest();
  return crypto.timingSafeEqual(h(a), h(b));
};

/** Secret we registered with the webhook, plus AbacatePay's HMAC signature. */
export function webhookAutentico(
  rawBody: string,
  secret: string | undefined,
  signature: string | undefined,
) {
  if (!secret || !signature) return false;
  const esperada = crypto
    .createHmac("sha256", env.ABACATEPAY_PUBLIC_KEY)
    .update(Buffer.from(rawBody, "utf8"))
    .digest("base64");
  return (
    igual(secret, env.ABACATEPAY_WEBHOOK_SECRET) && igual(signature, esperada)
  );
}

export type Evento = {
  id?: string;
  event?: string;
  data?: {
    subscription?: {
      id?: string;
      status?: string;
      cancelPolicy?: string | null;
      createdAt?: string;
      updatedAt?: string;
    };
    customer?: { id?: string };
    checkout?: { id?: string; externalId?: string };
  };
};

/**
 * Applies a subscription event. Each delivery id is handled once, in the same
 * transaction as its effect, so a failure is retried by AbacatePay. Events
 * about a subscription the company no longer uses are ignored, and a
 * cancelled subscription never comes back: events may arrive out of order.
 */
export async function aplicarEvento(e: Evento, rawBody: string) {
  const subs = e.data?.subscription;
  const [organizationId, plano] = (e.data?.checkout?.externalId ?? "").split(
    ".",
  );
  if (
    !e.id ||
    !e.event?.startsWith("subscription.") ||
    !subs?.id ||
    !organizationId ||
    !(plano === "fiscal" || planoIds.includes(plano as PlanoId))
  ) {
    return "ignorado";
  }
  const subsId = subs.id;
  return db.transaction(async (tx) => {
    const [novo] = await tx
      .insert(abacatePayWebhookEvent)
      .values({
        eventId: e.id as string,
        eventType: e.event as string,
        payload: rawBody,
      })
      .onConflictDoNothing()
      .returning();
    if (!novo) return "repetido";
    // Serializes events of one company, also before it has a subscription row.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`assinatura:${organizationId}`}))`,
    );
    const encerrar = (id: string) =>
      tx
        .insert(abacatePayAssinaturaEncerrada)
        .values({ assinaturaId: id })
        .onConflictDoNothing();
    const [encerrada] = await tx
      .select()
      .from(abacatePayAssinaturaEncerrada)
      .where(eq(abacatePayAssinaturaEncerrada.assinaturaId, subsId));
    const [atual] = await tx
      .select()
      .from(assinatura)
      .where(eq(assinatura.organizationId, organizationId))
      .for("update");
    const mesma = atual?.abacatepayAssinaturaId === subsId;
    if (e.event === "subscription.cancelled") await encerrar(subsId);
    const agora = Date.now();
    const inicio = new Date(subs.updatedAt ?? subs.createdAt ?? agora);
    const fimPago = fimDoMes(Number.isNaN(+inicio) ? new Date(agora) : inicio);

    if (plano === "fiscal") {
      // The add-on hangs off the plan's row; it is only sold with a plan.
      if (!atual) return "ignorado";
      const mesmaF = atual.fiscalAssinaturaId === subsId;
      // Renewals may arrive out of order: never move the paid end back.
      const ate =
        mesmaF && atual.fiscalAte && atual.fiscalAte > fimPago
          ? atual.fiscalAte
          : fimPago;
      if (encerrada) {
        // A charge that went through before the cancellation still pays
        // its month, but the add-on stays off.
        if (mesmaF && e.event === "subscription.renewed") {
          await tx
            .update(assinatura)
            .set({ fiscalAte: ate, atualizadaEm: new Date() })
            .where(eq(assinatura.organizationId, organizationId));
        }
        return "ignorado";
      }
      if (
        e.event === "subscription.completed" ||
        (e.event === "subscription.renewed" && mesmaF)
      ) {
        if (atual.fiscalAssinaturaId && !mesmaF) {
          await abacatepay("/subscriptions/cancel", {
            id: atual.fiscalAssinaturaId,
          }).catch((err: Error) => {
            if (!/not (found|active)/i.test(err.message)) throw err;
          });
          await encerrar(atual.fiscalAssinaturaId);
        }
        await tx
          .update(assinatura)
          .set({
            fiscal: true,
            fiscalAte: ate,
            fiscalAssinaturaId: subsId,
            atualizadaEm: new Date(),
          })
          .where(eq(assinatura.organizationId, organizationId));
        return "fiscal";
      }
      if (mesmaF && e.event === "subscription.cancelled") {
        await tx
          .update(assinatura)
          .set({
            fiscal: false,
            fiscalAte:
              subs.cancelPolicy === "NEXT_CYCLE" ? atual.fiscalAte : null,
            atualizadaEm: new Date(),
          })
          .where(eq(assinatura.organizationId, organizationId));
        return "fiscal-cancelado";
      }
      // A failed charge keeps the add-on while AbacatePay retries.
      return "ignorado";
    }

    if (encerrada || (mesma && atual?.status === "cancelada")) {
      return "ignorado";
    }

    if (
      e.event === "subscription.completed" ||
      (e.event === "subscription.renewed" && (mesma || !atual))
    ) {
      // A new plan replaces the old subscription: stop charging the old one.
      if (atual && !mesma && atual.status !== "cancelada") {
        await abacatepay("/subscriptions/cancel", {
          id: atual.abacatepayAssinaturaId,
        }).catch((err: Error) => {
          if (!/not (found|active)/i.test(err.message)) throw err;
        });
        await encerrar(atual.abacatepayAssinaturaId);
      }
      const dados = {
        plano: plano as PlanoId,
        status: "ativa",
        periodoAte: fimPago,
        abacatepayAssinaturaId: subsId,
        abacatepayClienteId: e.data?.customer?.id ?? null,
        abacatepayCheckoutId: e.data?.checkout?.id ?? null,
        atualizadaEm: new Date(),
      };
      await tx
        .insert(assinatura)
        .values({ organizationId, ...dados })
        .onConflictDoUpdate({ target: assinatura.organizationId, set: dados });
      return "ativa";
    }
    if (!mesma) return "ignorado";
    if (e.event === "subscription.payment_failed") {
      await tx
        .update(assinatura)
        .set({ status: "inadimplente", atualizadaEm: new Date() })
        .where(eq(assinatura.organizationId, organizationId));
      return "inadimplente";
    }
    if (e.event === "subscription.cancelled") {
      // Portal cancellations keep the paid month; every other cause ends now.
      await tx
        .update(assinatura)
        .set({
          status: "cancelada",
          periodoAte:
            subs.cancelPolicy === "NEXT_CYCLE"
              ? atual?.periodoAte
              : new Date(agora),
          atualizadaEm: new Date(),
        })
        .where(eq(assinatura.organizationId, organizationId));
      return "cancelada";
    }
    return "ignorado";
  });
}

/**
 * Cancels the fiscal add-on's subscription: charges stop now, access stays
 * until the paid month ends (fiscalAte). The portal only reaches the plan's
 * own checkout, so the add-on is cancelled here.
 */
export async function cancelarFiscal(organizationId: string) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`assinatura:${organizationId}`}))`,
    );
    const [a] = await tx
      .select()
      .from(assinatura)
      .where(eq(assinatura.organizationId, organizationId))
      .for("update");
    if (!a?.fiscal || !a.fiscalAssinaturaId) return false;
    await abacatepay("/subscriptions/cancel", {
      id: a.fiscalAssinaturaId,
    }).catch((err: Error) => {
      if (!/not (found|active)/i.test(err.message)) throw err;
    });
    await tx
      .insert(abacatePayAssinaturaEncerrada)
      .values({ assinaturaId: a.fiscalAssinaturaId })
      .onConflictDoNothing();
    await tx
      .update(assinatura)
      .set({ fiscal: false, atualizadaEm: new Date() })
      .where(eq(assinatura.organizationId, organizationId));
    return true;
  });
}
