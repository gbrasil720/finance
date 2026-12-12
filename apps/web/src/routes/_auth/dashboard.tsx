import { Card } from "@gestor-financeiro/ui/components/card";
import { createFileRoute } from "@tanstack/react-router";
import { ChartNoAxesCombined } from "lucide-react";
export const Route = createFileRoute("/_auth/dashboard")({
  component: Dashboard,
});
function Dashboard() {
  const { active } = Route.useRouteContext();
  return (
    <>
      <small>{active?.name}</small>
      <h1>Visão geral</h1>
      <Card className="panel empty">
        <ChartNoAxesCombined size={38} color="#dc5019" />
        <h2>Ainda não há movimentações</h2>
        <p>Os saldos, as entradas e as saídas da empresa aparecerão aqui.</p>
      </Card>
    </>
  );
}
