import { sincronizarErps } from "@gestor-financeiro/api/modules/integracao/erp/sincronizar";
import { entregarWebhooks } from "@gestor-financeiro/api/modules/integracao/webhooks";
import { sincronizarPlanilhas } from "@gestor-financeiro/api/modules/relatorios/planilha";
import { comDb } from "@gestor-financeiro/db";
import { env } from "@gestor-financeiro/env/server";
import type { ExecutionContext } from "hono";
import app from "./app";

// Cloudflare Workers entry (wrangler.jsonc). The Node server is index.ts.
type Bindings = {
  HYPERDRIVE: { connectionString: string };
  LIMITE_AUTH: { limit(o: { key: string }): Promise<{ success: boolean }> };
};

// Better Auth's limiter keeps counts in memory, which is per isolate here:
// password and code guessing are limited per client IP at the edge instead.
// So are certificate checks (CPU) and the company create/update that may
// answer "this CNPJ takes a certificate" (probing which CNPJs are taken);
// the API also limits those per person (packages/auth/src/limite.ts).
const tentativas =
  /^\/(api\/auth\/(sign-in|sign-up|two-factor|forget-password|reset-password|request-password-reset|send-verification-email|organization\/create$|organization\/update$)|(rpc|api-reference)\/confirmacao\/(desafio|certificado))/;

export default {
  async fetch(
    req: Request,
    b: Bindings,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (req.method === "POST" && tentativas.test(pathname)) {
      const ip = req.headers.get("cf-connecting-ip") ?? "";
      const { success } = await b.LIMITE_AUTH.limit({
        key: `${ip}:${pathname}`,
      });
      if (!success) {
        return Response.json(
          { message: "Muitas tentativas. Aguarde um minuto." },
          { status: 429 },
        );
      }
    }
    return comDb(b.HYPERDRIVE.connectionString, async () =>
      app.fetch(req, b, ctx),
    );
  },

  // Every minute (the Node server polls every 30 s).
  scheduled(
    evento: { scheduledTime: number },
    b: Bindings,
    ctx: ExecutionContext,
  ) {
    const tarefas: [string, () => Promise<unknown>][] = [
      ["webhooks", entregarWebhooks],
    ];
    if (env.ERP_CRED_KEY) tarefas.push(["erps", sincronizarErps]);
    // Spreadsheets every 15 min; each one refreshes about hourly.
    if (
      env.GOOGLE_CLIENT_ID &&
      new Date(evento.scheduledTime).getUTCMinutes() % 15 === 0
    ) {
      tarefas.push(["planilhas", sincronizarPlanilhas]);
    }
    ctx.waitUntil(
      comDb(b.HYPERDRIVE.connectionString, () =>
        Promise.all(
          tarefas.map(([nome, fn]) =>
            fn().catch((e: unknown) => console.error(nome, e)),
          ),
        ),
      ),
    );
  },
};
