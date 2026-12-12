import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { Payables } from "@/features/pagar/overview";
export const Route = createFileRoute("/_auth/contas-a-pagar")({
  component: Page,
});
function Page() {
  const { active, role } = Route.useRouteContext();
  if (!active) return null;
  return (
    <Payables
      key={active.id}
      company={active.id}
      write={hasPermission(role, { lancamento: ["criar"] })}
      edit={hasPermission(role, { lancamento: ["editar"] })}
      approve={hasPermission(role, { pagamento: ["aprovar"] })}
      admin={hasPermission(role, { organization: ["update"] })}
    />
  );
}
