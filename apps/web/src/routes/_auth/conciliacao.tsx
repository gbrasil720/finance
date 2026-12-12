import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { Retry } from "@/features/company/common";
import { Importer } from "@/features/conciliacao/importer";
import { api } from "@/features/tesouraria/shared";
export const Route = createFileRoute("/_auth/conciliacao")({
  validateSearch: z.object({ conta: z.uuid().optional().catch(undefined) }),
  component: Accounts,
});
function Accounts() {
  const { active, role } = Route.useRouteContext();
  const { conta } = Route.useSearch();
  const navigate = Route.useNavigate();
  const accounts = useQuery({
    queryKey: ["tesouraria", active?.id, "ativas"],
    queryFn: () => api.conta.listar({}),
    enabled: !!active,
  });
  if (!active) return null;
  if (accounts.isError) return <Retry />;
  if (accounts.isPending) return <p>Carregando contas…</p>;
  const account = accounts.data.find((a) => a.id === conta) ?? accounts.data[0];
  const write = hasPermission(role, { conciliacao: ["executar"] });
  return (
    <>
      <h1>Conciliação bancária</h1>
      {account ? (
        <>
          <div className="mt-5 grid max-w-sm min-w-0">
            <Select
              aria-label="Conta financeira"
              value={account.id}
              onValueChange={(conta) => navigate({ search: { conta } })}
            >
              {accounts.data.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.nome}
                </SelectItem>
              ))}
            </Select>
          </div>
          {write && (
            <Importer
              key={account.id}
              company={active.id}
              contaId={account.id}
              write={write}
            />
          )}
          <p>
            {write
              ? "Compare o extrato com os movimentos da conta."
              : "Consulta do extrato e dos movimentos da conta."}
          </p>
        </>
      ) : (
        <Card className="panel empty">
          <h2>Nenhuma conta ativa</h2>
          <Link className="underline" to="/contas">
            Ver contas bancárias
          </Link>
        </Card>
      )}
    </>
  );
}
