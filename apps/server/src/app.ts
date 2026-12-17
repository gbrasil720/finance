import { createContext } from "@gestor-financeiro/api/context";
import { ESPERA_503, erroPublico } from "@gestor-financeiro/api/index";
import { concluirBling } from "@gestor-financeiro/api/modules/integracao/erp/sincronizar";
import { ErroErp } from "@gestor-financeiro/api/modules/integracao/erp/tipos";
import { appRouter, publicRouter } from "@gestor-financeiro/api/routers/index";
import { auth } from "@gestor-financeiro/auth";
import { comFalhaDoBanco } from "@gestor-financeiro/db";
import { env } from "@gestor-financeiro/env/server";
import {
  aplicarEvento,
  confirmarPorPix,
  type Evento,
  type EventoPix,
  webhookAutentico,
} from "@gestor-financeiro/payments/lib/abacatepay";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIReferencePlugin } from "@orpc/openapi/plugins";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";

const app = new Hono();

app.use(logger());
// A 503 is worth retrying: say when.
app.use(async (c, next) => {
  await next();
  if (c.res.status === 503 && !c.res.headers.has("Retry-After")) {
    c.res.headers.set("Retry-After", String(ESPERA_503));
  }
});
// Outside oRPC (the session lookup, Better Auth, webhooks): the same split
// as erroPublico, as JSON.
app.onError((e, c) => {
  if (e instanceof HTTPException) return e.getResponse();
  const { status, message } = erroPublico(e);
  return c.json({ message }, status as 500);
});
app.use(
  "/*",
  cors({
    origin: env.CORS_ORIGIN,
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  }),
);

// The database failing under Better Auth is a 503, not its 401 or bare 500;
// a POST (sign-up, a new company, an invitation…) that lost it after a query
// is uncertain instead: trying again could create it twice.
app.on(["POST", "GET"], "/api/auth/*", (c) =>
  comFalhaDoBanco(c.req.method === "POST", () => auth.handler(c.req.raw)),
);

// Events are a few KB; the body is read before the signature can be checked.
app.post(
  "/api/payments/abacatepay/webhook",
  bodyLimit({ maxSize: 64 * 1024 }),
  async (c) => {
    const rawBody = await c.req.text();
    const secret =
      c.req.header("X-Webhook-Secret") ?? c.req.query("webhookSecret");
    if (
      !webhookAutentico(rawBody, secret, c.req.header("X-Webhook-Signature"))
    ) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    let evento: Evento & EventoPix;
    try {
      evento = JSON.parse(rawBody);
    } catch {
      return c.json({ error: "Invalid JSON" }, 400);
    }
    return c.json({
      ok: true,
      resultado: await aplicarEvento(evento, rawBody),
      confirmacao: await confirmarPorPix(evento),
    });
  },
);

// Bling sends the admin's browser back here after they authorize Konto in
// their own Bling app (the redirect URL registered there).
app.get("/api/erp/bling/callback", async (c) => {
  const volta = new URL("/configuracoes/integracoes", env.CORS_ORIGIN);
  volta.searchParams.set("erp", "bling");
  const code = c.req.query("code");
  const estado = c.req.query("state");
  try {
    if (!code || !estado) {
      throw new ErroErp("Autorização recusada no Bling", "recusada");
    }
    const sessao = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!sessao) throw new ErroErp("Sem sessão", "sessao");
    const empresa = await concluirBling(estado, code, sessao.user.id);
    volta.searchParams.set("bling", "ok");
    // The company that was connected: the admin may have switched since.
    volta.searchParams.set("empresa", empresa);
  } catch (e) {
    // A fixed reason, never free text: this URL can be forged and opened by
    // anyone. The real cause, when known, is in the card's último erro.
    volta.searchParams.set("bling", "erro");
    volta.searchParams.set(
      "motivo",
      (e instanceof ErroErp && e.codigo) || "falha",
    );
  }
  return c.redirect(volta.toString());
});

export const apiHandler = new OpenAPIHandler(appRouter, {
  plugins: [
    new OpenAPIReferencePlugin({
      schemaConverters: [new ZodToJsonSchemaConverter()],
    }),
  ],
  interceptors: [
    onError((error) => {
      console.error(error);
    }),
  ],
});

export const rpcHandler = new RPCHandler(appRouter, {
  interceptors: [
    onError((error) => {
      console.error(error);
    }),
  ],
});

// 2 MB covers a 1.000-row spreadsheet import; anything bigger is refused unread.
app.use("/*", bodyLimit({ maxSize: 2 * 1024 * 1024 }));

// ERP integrations: REST with an API key; docs at /api/v1 and /api/v1/spec.json.
const publicHandler = new OpenAPIHandler(publicRouter, {
  plugins: [
    new OpenAPIReferencePlugin({
      schemaConverters: [new ZodToJsonSchemaConverter()],
      specGenerateOptions: {
        info: { title: "Gestor Financeiro API", version: "1.0.0" },
        servers: [{ url: `${env.BETTER_AUTH_URL}/api/v1` }],
        components: {
          securitySchemes: { chave: { type: "http", scheme: "bearer" } },
        },
        security: [{ chave: [] }],
      },
    }),
  ],
  interceptors: [onError((error) => console.error(error))],
});

app.all("/api/v1/*", async (c) => {
  const { matched, response } = await publicHandler.handle(c.req.raw, {
    prefix: "/api/v1",
    context: { autorizacao: c.req.header("authorization") },
  });
  return matched ? c.newResponse(response.body, response) : c.notFound();
});

app.use("/*", async (c, next) => {
  const context = await createContext({ context: c });

  const rpcResult = await rpcHandler.handle(c.req.raw, {
    prefix: "/rpc",
    context: context,
  });

  if (rpcResult.matched) {
    return c.newResponse(rpcResult.response.body, rpcResult.response);
  }

  const apiResult = await apiHandler.handle(c.req.raw, {
    prefix: "/api-reference",
    context: context,
  });

  if (apiResult.matched) {
    return c.newResponse(apiResult.response.body, apiResult.response);
  }

  await next();
});

app.get("/", (c) => {
  return c.text("OK");
});

export default app;
