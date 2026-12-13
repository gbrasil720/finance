import { createFileRoute } from "@tanstack/react-router";
import { ReportsPage } from "@/features/relatorios/page";
export const Route = createFileRoute("/_auth/relatorios")({
  component: Relatorios,
});
function Relatorios() {
  const { active } = Route.useRouteContext();
  return active ? <ReportsPage key={active.id} company={active.id} /> : null;
}
