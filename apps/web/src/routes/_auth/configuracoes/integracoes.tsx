import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Skeleton } from "@gestor-financeiro/ui/components/skeleton";
import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Feature } from "@/features/assinatura/status";
import { Retry } from "@/features/company/common";
import { Erps } from "@/features/integracao/erps";
import { Guide } from "@/features/integracao/guide";
import { Keys } from "@/features/integracao/keys";
import { Webhooks } from "@/features/integracao/webhooks";
import { client } from "@/utils/orpc";

export const Route = createFileRoute("/_auth/configuracoes/integracoes")({
  validateSearch: z.object({
    erp: z.string().optional().catch(undefined),
    bling: z.enum(["ok", "erro"]).optional().catch(undefined),
    motivo: z.string().optional().catch(undefined),
  }),
  component: Integrations,
});

// Fixed texts by reason: the return URL can be forged, so it carries no text.
const motivosBling: Record<string, string> = {
  expirada: "Autorização expirada. Clique em Autorizar de novo.",
  sessao: "Entre no Konto e clique em Autorizar de novo.",
  recusada: "A autorização foi recusada no Bling.",
  falha: "Não foi possível autorizar o Bling. Veja o último erro no card.",
};

function Integrations() {
  const { active, role } = Route.useRouteContext();
  const { erp, bling, motivo } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [openBling] = useState(erp === "bling" && !!bling);
  useEffect(() => {
    if (erp !== "bling" || !bling) return;
    if (bling === "ok")
      toast.success("Bling autorizado.", { id: "bling-callback" });
    else
      toast.error(motivosBling[motivo ?? ""] ?? motivosBling.falha, {
        id: "bling-callback",
      });
    void navigate({ replace: true, search: {} });
  }, [erp, bling, motivo, navigate]);
  if (!active || !hasPermission(role, { organization: ["update"] }))
    return <p>Apenas administradores gerenciam integrações.</p>;
  return (
    <>
      <h1>Integrações</h1>
      <Erps key={active.id} company={active.id} openBling={openBling} />
      <Feature resource="api">
        <Keys key={active.id} company={active.id} />
        <Webhooks key={`webhooks-${active.id}`} company={active.id} />
      </Feature>
      <Guide />
      <SyncLog company={active.id} />
    </>
  );
}

const operations: Record<string, string> = {
  webhook: "Webhook",
  pessoa: "Pessoa",
  titulo: "Título",
  cancelar: "Cancelamento",
};
const erpNomes: Record<string, string> = {
  omie: "Omie",
  bling: "Bling",
  totvs: "Protheus",
  sap: "SAP Business One",
};
// ERP connector lines: erp:<erp> (sync) and erp:<erp>:baixa (payment sent back).
function operationLabel(op: string) {
  const [tipo, erp, baixa] = op.split(":");
  if (tipo === "erp" && erp) {
    const nome = erpNomes[erp] ?? erp;
    return baixa ? `Baixa enviada ao ${nome}` : `Sincronização ${nome}`;
  }
  return operations[op] ?? "Outra operação";
}
function SyncLog({ company }: { company: string }) {
  const [errors, setErrors] = useState(false);
  const query = useInfiniteQuery({
    queryKey: ["integracao", "log", company, errors],
    initialPageParam: undefined as Date | undefined,
    queryFn: ({ pageParam }) =>
      client.integracao.log({
        antesDe: pageParam,
        apenasErros: errors,
        limite: 25,
      }),
    getNextPageParam: (page) =>
      page.length === 25 ? page.at(-1)?.createdAt : undefined,
  });
  const rows = query.data?.pages.flat() ?? [];
  return (
    <Card className="panel" aria-busy={query.isFetching}>
      <div className="line">
        <h2>Log de sincronização</h2>
        <Button
          aria-pressed={errors}
          variant={errors ? "default" : "outline"}
          onClick={() => setErrors(!errors)}
        >
          Só erros
        </Button>
      </div>
      {query.isPending ? (
        <Skeleton className="h-20" />
      ) : rows.length === 0 && !query.isError ? (
        <p>
          {errors ? "Nenhum erro registrado." : "Ainda não há sincronizações."}
        </p>
      ) : (
        rows.map((row) => (
          <div className="line [overflow-wrap:anywhere]" key={row.id}>
            <div className="min-w-0">
              <b>{operationLabel(row.operacao)}</b> ·{" "}
              <code className="text-sm">{row.externoId}</code>
              <p>
                <time>{row.createdAt.toLocaleString("pt-BR")}</time> ·{" "}
                {row.operacao === "webhook"
                  ? (row.chave ?? "Entrega automática")
                  : row.operacao.startsWith("erp:")
                    ? "Conector de ERP"
                    : (row.chave ?? "Chave desconhecida")}
              </p>
            </div>
            {row.ok ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800">
                OK
              </span>
            ) : (
              <span className="min-w-0 flex-[1_1_260px] text-sm text-red-800">
                {row.erro || "Erro na sincronização"}
              </span>
            )}
          </div>
        ))
      )}
      {query.isError && <Retry />}
      {query.hasNextPage && (
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => query.fetchNextPage()}
        >
          {query.isFetching ? "Carregando…" : "Carregar mais"}
        </Button>
      )}
    </Card>
  );
}
