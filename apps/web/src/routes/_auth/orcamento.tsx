import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { Feature } from "@/features/assinatura/status";
import { BudgetPage } from "@/features/orcamento/page";
export const Route = createFileRoute("/_auth/orcamento")({
  component: () => (
    <Feature resource="orcamento">
      <Orcamento />
    </Feature>
  ),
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
