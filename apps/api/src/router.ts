import type { RouterClient } from "@orpc/server";
import { cadastrosModule } from "./modules/cadastros";
import { empresaModule } from "./modules/empresa";
import { healthModule } from "./modules/health";

export const appRouter = {
  healthCheck: healthModule,
  empresa: empresaModule,
  cadastros: cadastrosModule,
};
export type AppRouter = typeof appRouter;
export type AppRouterClient = RouterClient<typeof appRouter>;
