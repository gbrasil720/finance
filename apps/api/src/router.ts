import type { RouterClient } from "@orpc/server";
import { cadastrosModule } from "./modules/cadastros";
import { empresaModule } from "./modules/empresa";
import { healthModule } from "./modules/health";
import { tesourariaModule } from "./modules/tesouraria";

export const appRouter = {
  healthCheck: healthModule,
  empresa: empresaModule,
  cadastros: cadastrosModule,
  tesouraria: tesourariaModule,
};
export type AppRouter = typeof appRouter;
export type AppRouterClient = RouterClient<typeof appRouter>;
