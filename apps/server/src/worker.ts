import { sincronizarErps } from "@gestor-financeiro/api/modules/integracao/erp/sincronizar";
import { entregarWebhooks } from "@gestor-financeiro/api/modules/integracao/webhooks";
import { sincronizarPlanilhas } from "@gestor-financeiro/api/modules/relatorios/planilha";
import { comDb } from "@gestor-financeiro/db";
import { env } from "@gestor-financeiro/env/server";
import type { ExecutionContext } from "hono";
import app from "./app";

// Cloudflare Workers entry (wrangler.jsonc). The Node server is index.ts.
type Bindings = { HYPERDRIVE: { connectionString: string } };

export default {
  fetch: (req: Request, b: Bindings, ctx: ExecutionContext) =>
    comDb(b.HYPERDRIVE.connectionString, async () => app.fetch(req, b, ctx)),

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
