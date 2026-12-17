import type { RouterClient } from "@orpc/server";
import { assinaturaModule } from "./modules/assinatura";
import { cadastrosModule } from "./modules/cadastros";
import { conciliacaoModule } from "./modules/conciliacao";
import { confirmacaoModule } from "./modules/confirmacao";
import { empresaModule } from "./modules/empresa";
import { fiscalModule } from "./modules/fiscal";
import { fluxoModule } from "./modules/fluxo";
import { healthModule } from "./modules/health";
import { integracaoModule } from "./modules/integracao";
import { apiPublica } from "./modules/integracao/api";
import { onboardingModule } from "./modules/onboarding";
import { orcamentoModule } from "./modules/orcamento";
import { pagarModule, receberModule } from "./modules/pagar";
import { relatoriosModule } from "./modules/relatorios";
import { conviteModule, sociosModule } from "./modules/socios";
import { tesourariaModule } from "./modules/tesouraria";

export const appRouter = {
  healthCheck: healthModule,
  empresa: empresaModule,
  cadastros: cadastrosModule,
  tesouraria: tesourariaModule,
  conciliacao: conciliacaoModule,
  fiscal: fiscalModule,
  pagar: pagarModule,
  receber: receberModule,
  fluxo: fluxoModule,
  orcamento: orcamentoModule,
  relatorios: relatoriosModule,
  assinatura: assinaturaModule,
  integracao: integracaoModule,
  onboarding: onboardingModule,
  socios: sociosModule,
  convite: conviteModule,
  confirmacao: confirmacaoModule,
};
export type AppRouter = typeof appRouter;

/** Public REST API for ERPs (API key auth), served under /api/v1. */
export const publicRouter = apiPublica;
export type AppRouterClient = RouterClient<typeof appRouter>;
