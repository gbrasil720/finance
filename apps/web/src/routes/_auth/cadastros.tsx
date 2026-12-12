import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { Card } from "@gestor-financeiro/ui/components/card";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { Lists } from "@/features/cadastros/lists";
import { People } from "@/features/cadastros/people";
import "@/features/cadastros/records.css";

const sections = ["pessoa", "conta", "centroCusto", "formaPagamento"] as const;
const titles = {
  pessoa: "Clientes e fornecedores",
  conta: "Plano de contas",
  centroCusto: "Centros de custo",
  formaPagamento: "Formas de pagamento",
};
export const Route = createFileRoute("/_auth/cadastros")({
  validateSearch: z.object({
    aba: z.enum(sections).optional().catch(undefined),
  }),
  component: Records,
});
function Records() {
  const { active, role } = Route.useRouteContext();
  const { aba = "pessoa" } = Route.useSearch();
  if (!active) return null;
  const props = {
    edit: hasPermission(role, { cadastro: ["editar"] }),
    company: active.id,
  };
  return (
    <>
      <h1>Cadastros</h1>
      <nav aria-label="Cadastros" className="record-links">
        {sections.map((key) => (
          <Link
            key={key}
            to="/cadastros"
            search={{ aba: key }}
            aria-current={key === aba ? "page" : undefined}
          >
            {titles[key]}
          </Link>
        ))}
      </nav>
      <Card className="panel" key={active.id}>
        <h2>{titles[aba]}</h2>
        {aba === "pessoa" ? (
          <People {...props} />
        ) : (
          <Lists {...props} kind={aba} key={aba} />
        )}
      </Card>
    </>
  );
}
