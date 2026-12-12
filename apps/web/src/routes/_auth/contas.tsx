import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { Overview } from "@/features/tesouraria/overview";
export const Route = createFileRoute("/_auth/contas")({ component: Accounts });
function Accounts() {
  const { active, role } = Route.useRouteContext();
  if (!active) return null;
  return (
    <Overview
      key={active.id}
      company={active.id}
      write={hasPermission(role, { lancamento: ["criar"] })}
      edit={hasPermission(role, { cadastro: ["editar"] })}
    />
  );
}
