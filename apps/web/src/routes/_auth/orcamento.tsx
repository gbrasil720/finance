import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { BudgetPage } from "@/features/orcamento/page";
export const Route = createFileRoute("/_auth/orcamento")({
  component: Orcamento,
});
function Orcamento() {
  const { active, role } = Route.useRouteContext();
  return active ? (
    <BudgetPage
      key={active.id}
      company={active.id}
      write={hasPermission(role, { cadastro: ["editar"] })}
    />
  ) : null;
}
