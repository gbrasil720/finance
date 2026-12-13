import { createFileRoute } from "@tanstack/react-router";
import { CashPage } from "@/features/fluxo/page";
export const Route = createFileRoute("/_auth/fluxo-caixa")({ component: Page });
function Page() {
  const { active } = Route.useRouteContext();
  return active ? <CashPage key={active.id} company={active.id} /> : null;
}
