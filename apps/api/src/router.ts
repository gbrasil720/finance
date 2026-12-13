import type { RouterClient } from "@orpc/server";
import { assinaturaModule } from "./modules/assinatura";
import { cadastrosModule } from "./modules/cadastros";
import { conciliacaoModule } from "./modules/conciliacao";
import { empresaModule } from "./modules/empresa";
import { fluxoModule } from "./modules/fluxo";
import { healthModule } from "./modules/health";
import { orcamentoModule } from "./modules/orcamento";
import { pagarModule, receberModule } from "./modules/pagar";
import { relatoriosModule } from "./modules/relatorios";
import { tesourariaModule } from "./modules/tesouraria";

export const appRouter = {
  healthCheck: healthModule,
  empresa: empresaModule,
  cadastros: cadastrosModule,
  tesouraria: tesourariaModule,
  conciliacao: conciliacaoModule,
  pagar: pagarModule,
  receber: receberModule,
  fluxo: fluxoModule,
  orcamento: orcamentoModule,
  relatorios: relatoriosModule,
  assinatura: assinaturaModule,
};
export type AppRouter = typeof appRouter;
export type AppRouterClient = RouterClient<typeof appRouter>;
