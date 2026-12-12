import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { Button } from "@gestor-financeiro/ui/components/button";
import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Retry } from "@/features/company/common";
import { client } from "@/utils/orpc";
export const Route = createFileRoute("/_auth/configuracoes/auditoria")({
  component: Audit,
});
const labels: Record<string, string> = {
  criar: "Empresa criada",
  editar: "Empresa atualizada",
  entrar: "Membro adicionado",
  remover: "Membro removido",
  alterar_papel: "Perfil de acesso alterado",
  convidar: "Convite enviado",
  cancelar: "Convite cancelado",
};
function Audit() {
  const { active, role } = Route.useRouteContext();
  const enabled = hasPermission(role, { auditoria: ["ver"] });
  const query = useInfiniteQuery({
    enabled,
    queryKey: ["audit", active?.id],
    initialPageParam: undefined as Date | undefined,
    queryFn: ({ pageParam }) =>
      client.empresa.auditoria({ antesDe: pageParam, limite: 25 }),
    getNextPageParam: (page) =>
      page.length === 25 ? page.at(-1)?.createdAt : undefined,
  });
  if (!enabled) return <p>Acesso restrito aos administradores.</p>;
  const rows = query.data?.pages.flat() ?? [];
  return (
    <>
      <h1>Auditoria</h1>
      <section className="panel">
        {query.isPending
          ? "Carregando histórico…"
          : !rows.length && !query.isError
            ? "Nenhuma atividade registrada."
            : rows.map((r) => (
                <div className="line" key={r.id}>
                  <div>
                    <b>{labels[r.action] ?? r.entity}</b>
                    <p>
                      {r.userName ?? "Sistema"} {r.userEmail}
                    </p>
                  </div>
                  <time>{new Date(r.createdAt).toLocaleString("pt-BR")}</time>
                </div>
              ))}
        {query.isError && <Retry />}
        {query.hasNextPage && (
          <Button
            disabled={query.isFetching}
            variant="outline"
            onClick={() => query.fetchNextPage()}
          >
            Carregar mais
          </Button>
        )}
      </section>
    </>
  );
}
