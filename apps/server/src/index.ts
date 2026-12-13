import { createContext } from "@gestor-financeiro/api/context";
import { sincronizarPlanilhas } from "@gestor-financeiro/api/modules/relatorios/planilha";
import { appRouter } from "@gestor-financeiro/api/routers/index";
import { auth } from "@gestor-financeiro/auth";
import { env } from "@gestor-financeiro/env/server";
import {
  createAbacatePayHostedCheckout,
  getStoredAbacatePayCheckout,
  processAbacatePayWebhook,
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
import type { ContentfulStatusCode } from "hono/utils/http-status";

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

app.post("/api/payments/abacatepay/checkout", async (c) => {
  const session = await auth.api.getSession({
    headers: c.req.raw.headers,
  });
  const checkout = await createAbacatePayHostedCheckout({
    userId: session?.user?.id ?? null,
    customerEmail: session?.user?.email ?? null,
  });
  return c.json({ data: checkout, success: true, error: null });
});

app.post("/api/payments/abacatepay/webhook", async (c) => {
  const requestUrl = new URL(c.req.url);
  if (
    requestUrl.searchParams.get("webhookSecret") !==
    env.ABACATEPAY_WEBHOOK_SECRET
  ) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const signature = c.req.header("X-Webhook-Signature");
  if (!signature) {
    return c.json({ error: "Missing X-Webhook-Signature" }, 400);
  }

  const rawBody = await c.req.text();
  const result = await processAbacatePayWebhook(rawBody, signature);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

app.get("/api/payments/abacatepay/checkout/:checkoutId", async (c) => {
  const checkout = await getStoredAbacatePayCheckout(c.req.param("checkoutId"));
  if (!checkout) {
    return c.json({ error: "Checkout not found" }, 404);
  }

  return c.json({ data: checkout, success: true, error: null });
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
    port: 3000,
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
