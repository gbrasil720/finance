import { createContext } from "@gestor-financeiro/api/context";
import {
  concluirBling,
  sincronizarErps,
} from "@gestor-financeiro/api/modules/integracao/erp/sincronizar";
import { ErroErp } from "@gestor-financeiro/api/modules/integracao/erp/tipos";
import { entregarWebhooks } from "@gestor-financeiro/api/modules/integracao/webhooks";
import { sincronizarPlanilhas } from "@gestor-financeiro/api/modules/relatorios/planilha";
import { appRouter, publicRouter } from "@gestor-financeiro/api/routers/index";
import { auth } from "@gestor-financeiro/auth";
import { env } from "@gestor-financeiro/env/server";
import {
  aplicarEvento,
  type Evento,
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
import { logger } from "hono/logger";

const app = new Hono();

app.use(logger());
app.use(
  "/*",
  cors({
    origin: env.CORS_ORIGIN,
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  }),
);

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));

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
    let evento: Evento;
    try {
      evento = JSON.parse(rawBody);
    } catch {
      return c.json({ error: "Invalid JSON" }, 400);
    }
    return c.json({
      ok: true,
      resultado: await aplicarEvento(evento, rawBody),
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

import { serve } from "@hono/node-server";

serve(
  {
    fetch: app.fetch,
    port: Number(process.env.PORT) || 3000,
  },
  (info) => {
    console.log(`Server is running on http://localhost:${info.port}`);
  },
);

// Keeps exported Google spreadsheets current; each one refreshes about hourly.
if (env.GOOGLE_CLIENT_ID) {
  setInterval(
    () => sincronizarPlanilhas().catch((e) => console.error("planilhas", e)),
    15 * 60_000,
  );
}

// Outbound ERP webhooks: each endpoint is checked about every 30 seconds.
setInterval(
  () => entregarWebhooks().catch((e) => console.error("webhooks", e)),
  30_000,
);

// ERP connectors: due connections are picked up every 30 seconds.
if (env.ERP_CRED_KEY) {
  setInterval(
    () => sincronizarErps().catch((e) => console.error("erps", e)),
    30_000,
  );
}
