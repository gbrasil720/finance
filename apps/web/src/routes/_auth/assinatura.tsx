import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { SubscriptionPage } from "@/features/assinatura/page";
export const Route = createFileRoute("/_auth/assinatura")({
  component: Assinatura,
});
function Assinatura() {
  const { active, role } = Route.useRouteContext();
  return active ? (
    <SubscriptionPage
      company={active.id}
      admin={hasPermission(role, { plano: ["gerenciar"] })}
    />
  ) : null;
}
