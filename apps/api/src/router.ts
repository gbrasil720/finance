import type { RouterClient } from "@orpc/server";
import { authModule } from "./modules/auth";
import { healthModule } from "./modules/health";

export const appRouter = {
  healthCheck: healthModule,
  privateData: authModule,
};
export type AppRouter = typeof appRouter;
export type AppRouterClient = RouterClient<typeof appRouter>;
