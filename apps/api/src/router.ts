import type { RouterClient } from "@orpc/server";
import { empresaModule } from "./modules/empresa";
import { healthModule } from "./modules/health";

export const appRouter = {
  healthCheck: healthModule,
  empresa: empresaModule,
};
export type AppRouter = typeof appRouter;
export type AppRouterClient = RouterClient<typeof appRouter>;
