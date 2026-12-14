import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { Card } from "@gestor-financeiro/ui/components/card";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSubscription } from "@/features/assinatura/status";
import { Retry } from "@/features/company/common";
import { FiscalPage } from "@/features/fiscal/page";

export const Route = createFileRoute("/_auth/fiscal")({ component: Page });
function Page() {
  const { active, role } = Route.useRouteContext();
  const { data, isError } = useSubscription();
  if (!active) return null;
  if (!data) return isError ? <Retry /> : <p>Carregando assinatura…</p>;
  if (!data.recursos.includes("fiscal"))
    return (
      <Card className="panel empty">
        <h2>Fiscal e tributário</h2>
        <p>
          Fiscal é um módulo adicional pago para importar NF-e, consultar
          impostos e lançar guias em contas a pagar.
        </p>
        <Link className="underline" to="/assinatura" hash="fiscal">
          Ver assinatura
        </Link>
      </Card>
    );
  return (
    <FiscalPage
      key={active.id}
      company={active.id}
      edit={!data.bloqueada && hasPermission(role, { lancamento: ["editar"] })}
      write={!data.bloqueada && hasPermission(role, { lancamento: ["criar"] })}
      admin={
        !data.bloqueada && hasPermission(role, { organization: ["update"] })
      }
    />
  );
}
