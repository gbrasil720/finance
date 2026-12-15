import { sincronizarErps } from "@gestor-financeiro/api/modules/integracao/erp/sincronizar";
import { entregarWebhooks } from "@gestor-financeiro/api/modules/integracao/webhooks";
import { sincronizarPlanilhas } from "@gestor-financeiro/api/modules/relatorios/planilha";
import { env } from "@gestor-financeiro/env/server";
import { serve } from "@hono/node-server";
import app from "./app";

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
