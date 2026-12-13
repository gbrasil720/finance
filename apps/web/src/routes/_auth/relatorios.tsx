import { createFileRoute } from "@tanstack/react-router";
import { Feature } from "@/features/assinatura/status";
import { ReportsPage } from "@/features/relatorios/page";
export const Route = createFileRoute("/_auth/relatorios")({
  component: () => (
    <Feature resource="dre">
      <Relatorios />
    </Feature>
  ),
});
function Relatorios() {
  const { active } = Route.useRouteContext();
  return active ? <ReportsPage key={active.id} company={active.id} /> : null;
}
