import {
  hasPermission,
  type RoleName,
} from "@gestor-financeiro/auth/permissions";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Skeleton } from "@gestor-financeiro/ui/components/skeleton";
import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Retry } from "@/features/company/common";
import { profiles } from "@/features/company/profiles";
import { client } from "@/utils/orpc";
export const Route = createFileRoute("/_auth/configuracoes/auditoria")({
  component: Audit,
});
type Row = {
  action: string;
  entity: string;
  data: unknown;
};

const roleLabel = (role: unknown) =>
  profiles[role as RoleName]?.[0] ?? String(role ?? "");

/** One readable sentence per audit row: what happened and to whom. */
function describe({ action, entity, data }: Row) {
  const d = (data ?? {}) as Record<string, unknown>;
  const email = d.email ? String(d.email) : "";
  switch (`${entity}.${action}`) {
    case "empresa.criar":
      return ["Empresa criada", d.name ? `${d.name}` : ""];
    case "empresa.editar":
      return ["Dados da empresa atualizados", ""];
    case "membro.entrar":
      return ["Membro adicionado", `${email} como ${roleLabel(d.role)}`];
    case "membro.remover":
      return ["Membro removido", email];
    case "membro.alterar_papel":
      return [
        "Perfil de acesso alterado",
        `${email}: ${roleLabel(d.de)} → ${roleLabel(d.para)}`,
      ];
    case "convite.convidar":
      return ["Convite enviado", `${email} como ${roleLabel(d.role)}`];
    case "convite.cancelar":
      return ["Convite cancelado", email];
    case "convite.aceitar":
      return ["Convite aceito", `${email} entrou como ${roleLabel(d.role)}`];
    case "convite.recusar":
      return ["Convite recusado", email];
    default:
      return [`${entity}: ${action}`, ""];
  }
}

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
      <Card className="panel" aria-busy={query.isFetching}>
        {query.isPending ? (
          <Skeleton className="h-28" aria-label="Carregando histórico…" />
        ) : !rows.length && !query.isError ? (
          "Nenhuma atividade registrada."
        ) : (
          rows.map((r) => {
            const [title, detail] = describe(r);
            return (
              <div className="line" key={r.id}>
                <div>
                  <b>{title}</b>
                  {detail && <p>{detail}</p>}
                  <p>
                    por {r.userName ?? "Sistema"}
                    {r.userEmail ? ` (${r.userEmail})` : ""}
                  </p>
                </div>
                <time>{new Date(r.createdAt).toLocaleString("pt-BR")}</time>
              </div>
            );
          })
        )}
        {query.isError && <Retry />}
        {query.hasNextPage && (
          <Button
            disabled={query.isFetching}
            variant="outline"
            onClick={() => query.fetchNextPage()}
          >
            {query.isFetching ? "Carregando…" : "Carregar mais"}
          </Button>
        )}
      </Card>
    </>
  );
}
