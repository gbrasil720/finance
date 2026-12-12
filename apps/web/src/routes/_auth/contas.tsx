import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { Overview } from "@/features/tesouraria/overview";
import { Statement } from "@/features/tesouraria/statement";
export const Route = createFileRoute("/_auth/contas")({
  validateSearch: z.object({ conta: z.uuid().optional().catch(undefined) }),
  component: Accounts,
});
function Accounts() {
  const { active, role } = Route.useRouteContext();
  const { conta } = Route.useSearch();
  if (!active) return null;
  const write = hasPermission(role, { lancamento: ["criar"] });
  if (conta)
    return (
      <Statement
        key={active.id + conta}
        company={active.id}
        id={conta}
        write={write}
      />
    );
  return (
    <Overview
      key={active.id}
      company={active.id}
      write={write}
      edit={hasPermission(role, { cadastro: ["editar"] })}
    />
  );
}
