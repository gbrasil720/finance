import crypto from "node:crypto";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { planoDaEmpresa } from "@gestor-financeiro/auth/plano-empresa";
import { db } from "@gestor-financeiro/db";
import {
  integracaoLog,
  webhookEndpoint,
} from "@gestor-financeiro/db/schema/integracao";
import { withTenant } from "@gestor-financeiro/db/tenant";
import { eq, inArray, lte, sql } from "drizzle-orm";
import { titulosDesde } from "./api";

const LOTE = 100;
const PAUSA = 30_000;

// Addresses a webhook must never reach: the server's own network.
const bloqueados = new net.BlockList();
for (const [rede, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  bloqueados.addSubnet(rede, bits, "ipv4");
}
for (const [rede, bits] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  bloqueados.addSubnet(rede, bits, "ipv6");
}

/** Local receivers only in tests and development, never in production. */
const permitirLocal = () =>
  process.env.NODE_ENV !== "production" &&
  process.env.WEBHOOK_PERMITIR_LOCAL === "1";

// BlockList matches IPv4-mapped IPv6 (::ffff:7f00:1) against the IPv4 rules.
export function enderecoBloqueado(ip: string) {
  const tipo = net.isIPv4(ip) ? "ipv4" : "ipv6";
  return !permitirLocal() && bloqueados.check(ip, tipo);
}

/** https URL (http only for local tests) whose host is not a blocked IP. */
export function urlValida(texto: string) {
  let u: URL;
  try {
    u = new URL(texto);
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.protocol !== "https:" && !(permitirLocal() && u.protocol === "http:")) {
    return false;
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  return !(net.isIP(host) && enderecoBloqueado(host));
}

// The check runs on the address actually connected to, so a DNS answer that
// changes between validation and request (rebinding) cannot reach inside.
// Node asks for every address (happy eyeballs) or for one; refuse both
// answers when any address is internal.
const lookupSeguro = ((
  host: string,
  opts: dns.LookupOptions,
  cb: (
    err: Error | null,
    address: string | dns.LookupAddress[],
    family?: number,
  ) => void,
) =>
  dns.lookup(host, { ...opts, all: true }, (err, enderecos) => {
    if (err) return cb(err, "");
    if (
      !enderecos.length ||
      enderecos.some((e) => enderecoBloqueado(e.address))
    ) {
      return cb(new Error("Endereço interno não permitido"), "");
    }
    if (opts.all) return cb(null, enderecos);
    const [primeiro] = enderecos;
    cb(null, primeiro?.address ?? "", primeiro?.family);
  })) as unknown as net.LookupFunction;

const naWorker =
  typeof navigator !== "undefined" &&
  navigator.userAgent === "Cloudflare-Workers";

/**
 * The Workers path of enviar/pedir: there is no custom DNS lookup, so only
 * urlValida runs here (https, no private IP literal).
 * ponytail: relies on Cloudflare's network not routing to private addresses
 * (RFC 1918, loopback, link-local), which stands in for lookupSeguro; Node
 * keeps the lookup check.
 */
async function porFetch(
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  ms: number,
  limite: number,
) {
  const res = await fetch(url, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(ms),
  });
  const partes: Uint8Array[] = [];
  let n = 0;
  if (limite && res.body) {
    for await (const b of res.body as unknown as AsyncIterable<Uint8Array>) {
      n += b.length;
      if (n > limite) {
        throw new Error(`Resposta grande demais (${limite / 1024 / 1024} MB)`);
      }
      partes.push(b);
    }
  } else await res.body?.cancel();
  return {
    status: res.status,
    texto: Buffer.concat(partes).toString("utf8"),
    cookies: res.headers.getSetCookie(),
  };
}

/** POSTs a signed JSON body. Resolves with the HTTP status; no redirects. */
export function enviar(url: string, segredo: string, corpo: unknown) {
  const body = JSON.stringify(corpo);
  const ts = Math.floor(Date.now() / 1000).toString();
  const assinatura = crypto
    .createHmac("sha256", segredo)
    .update(`${ts}.${body}`)
    .digest("hex");
  const u = new URL(url);
  if (!urlValida(url)) return Promise.reject(new Error("URL não permitida"));
  const cabecalhos = {
    "Content-Type": "application/json",
    "User-Agent": "GestorFinanceiro-Webhook/1",
    "X-GF-Timestamp": ts,
    "X-GF-Assinatura": `sha256=${assinatura}`,
  };
  if (naWorker) {
    return porFetch(
      url,
      { method: "POST", headers: cabecalhos, body },
      10_000,
      0,
    ).then((r) => r.status);
  }
  const mod = u.protocol === "https:" ? https : http;
  return new Promise<number>((resolve, reject) => {
    const req = mod.request(
      u,
      {
        method: "POST",
        lookup: lookupSeguro,
        headers: {
          ...cabecalhos,
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        // Only the status matters; do not read what the receiver streams.
        clearTimeout(prazo);
        resolve(res.statusCode ?? 0);
        res.destroy();
      },
    );
    // A whole-request deadline: a receiver that drips bytes resets an idle timeout.
    const prazo = setTimeout(
      () => req.destroy(new Error("Tempo esgotado (10 s)")),
      10_000,
    );
    req.on("error", (e) => {
      clearTimeout(prazo);
      reject(e);
    });
    req.end(body);
  });
}

export type Resposta = { status: number; texto: string; cookies: string[] };

/**
 * A request to a URL the company typed (its ERP server), under the same
 * SSRF rules as webhooks: https, public addresses only (checked on the
 * address connected to), no redirects, a 30 s deadline and a 10 MB answer.
 */
export function pedir(
  url: string,
  {
    method = "GET",
    headers = {},
    body,
  }: { method?: string; headers?: Record<string, string>; body?: string } = {},
) {
  if (!urlValida(url)) return Promise.reject(new Error("URL não permitida"));
  if (naWorker) {
    return porFetch(
      url,
      {
        method,
        headers: {
          "User-Agent": "Konto-ERP/1",
          Accept: "application/json",
          ...headers,
        },
        body,
      },
      30_000,
      10 * 1024 * 1024,
    );
  }
  const u = new URL(url);
  const mod = u.protocol === "https:" ? https : http;
  return new Promise<Resposta>((resolve, reject) => {
    const req = mod.request(
      u,
      {
        method,
        lookup: lookupSeguro,
        headers: {
          "User-Agent": "Konto-ERP/1",
          Accept: "application/json",
          ...(body
            ? { "Content-Length": String(Buffer.byteLength(body)) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const partes: Buffer[] = [];
        let n = 0;
        res.on("data", (b: Buffer) => {
          n += b.length;
          if (n > 10 * 1024 * 1024) {
            req.destroy(new Error("Resposta grande demais (10 MB)"));
          } else partes.push(b);
        });
        res.on("end", () => {
          clearTimeout(prazo);
          resolve({
            status: res.statusCode ?? 0,
            texto: Buffer.concat(partes).toString("utf8"),
            cookies: res.headers["set-cookie"] ?? [],
          });
        });
        res.on("error", (e) => {
          clearTimeout(prazo);
          reject(e);
        });
      },
    );
    const prazo = setTimeout(
      () => req.destroy(new Error("Tempo esgotado (30 s)")),
      30_000,
    );
    req.on("error", (e) => {
      clearTimeout(prazo);
      reject(e);
    });
    req.end(body);
  });
}

export const novoSegredo = () =>
  `whsec_${crypto.randomBytes(24).toString("base64url")}`;

type Endpoint = typeof webhookEndpoint.$inferSelect;

/**
 * Delivers the títulos changed since each due endpoint's cursor. Runs outside
 * any tenant to claim work across companies; reads each one inside its own.
 */
export async function entregarWebhooks() {
  const devidos = await db
    .update(webhookEndpoint)
    // Lease: another process skips it until this run reschedules it.
    .set({ proximaEm: sql`now() + interval '5 minutes'` })
    .where(
      inArray(
        webhookEndpoint.id,
        db
          .select({ id: webhookEndpoint.id })
          .from(webhookEndpoint)
          .where(lte(webhookEndpoint.proximaEm, sql`now()`))
          .orderBy(webhookEndpoint.proximaEm)
          .limit(20)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
  await Promise.all(devidos.map(entregar));
  return devidos.length;
}

async function entregar(w: Endpoint) {
  const reagendar = (ms: number, extra: Partial<Endpoint> = {}) =>
    db
      .update(webhookEndpoint)
      .set({ proximaEm: new Date(Date.now() + ms), ...extra })
      .where(eq(webhookEndpoint.id, w.id));
  const plano = await planoDaEmpresa(w.organizationId);
  if (!plano.recursos.includes("api") || plano.bloqueada) {
    return reagendar(3_600_000);
  }
  const pagina = await withTenant(w.organizationId, (tx) =>
    titulosDesde(tx, w.cursor, LOTE),
  );
  if (!pagina.itens.length) return reagendar(PAUSA);
  let erro: string | null = null;
  let status: number | null = null;
  try {
    status = await enviar(w.url, w.segredo, {
      evento: "titulos.alterados",
      empresa: w.organizationId,
      itens: pagina.itens,
      proximo: pagina.proximo,
    });
    if (status < 200 || status >= 300) erro = `Resposta HTTP ${status}`;
  } catch (e) {
    erro = e instanceof Error ? e.message : "Falha na entrega";
  }
  await withTenant(w.organizationId, (tx) =>
    tx.insert(integracaoLog).values({
      organizationId: w.organizationId,
      operacao: "webhook",
      externoId: `${pagina.itens.length} ${pagina.itens.length === 1 ? "título" : "títulos"}`,
      ok: !erro,
      erro,
    }),
  );
  if (erro) {
    // 30 s, 1 min, 2 min... up to 1 h; the cursor waits for a success.
    const falhas = w.falhas + 1;
    return reagendar(Math.min(PAUSA * 2 ** (falhas - 1), 3_600_000), {
      falhas,
      ultimoStatus: status,
      ultimoErro: erro,
    });
  }
  return reagendar(pagina.itens.length === LOTE ? 0 : PAUSA, {
    cursor: pagina.proximo,
    falhas: 0,
    ultimoStatus: status,
    ultimoErro: null,
    ultimaEntregaEm: new Date(),
  });
}
