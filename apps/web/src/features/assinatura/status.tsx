import { planoIds, planos, type Recurso } from "@gestor-financeiro/auth/planos";
import { Card } from "@gestor-financeiro/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { client } from "@/utils/orpc";
import { Retry } from "../company/common";
import { daysLeft } from "./model";

const workspace = getRouteApi("/_auth");
export function useSubscription() {
  const { active } = workspace.useRouteContext();
  return useQuery({
    queryKey: ["assinatura", active?.id],
    queryFn: () => client.assinatura.status(),
    enabled: !!active,
    // Picks up a trial or paid period that ends while the tab stays open.
    refetchInterval: 5 * 60_000,
  });
}
export function SubscriptionBanner() {
  const { data } = useSubscription();
  if (!data) return null;
  const days = daysLeft(data.ate);
  let message: string;
  if (data.bloqueada) message = "Empresa em modo leitura — assine um plano";
  else if (data.status === "inadimplente")
    message = "Pagamento pendente — confira a assinatura";
  else if (data.status === "teste" && days <= 3)
    message = `Seu teste termina em ${days} ${days === 1 ? "dia" : "dias"} — ver planos`;
  else return null;
  return (
    <Link
      className="mb-5 block rounded-lg border bg-white px-4 py-2 text-sm hover:underline print:hidden"
      to="/assinatura"
    >
      {message}
    </Link>
  );
}

export function Feature({
  resource,
  children,
}: {
  resource: Recurso;
  children: ReactNode;
}) {
  const { data, isError } = useSubscription();
  if (!data) return isError ? <Retry /> : <p>Carregando assinatura…</p>;
  if (data.recursos.includes(resource)) return children;
  const id = planoIds.find((id) =>
    planos[id].recursos.some((r) => r === resource),
  );
  const link = (
    <Link className="underline" to="/assinatura">
      {id ? `Disponível no plano ${planos[id].nome}` : "Ver planos"}
    </Link>
  );
  if (resource === "google")
    return <p>Google Sheets e Looker Studio · {link}</p>;
  return (
    <Card className="panel empty">
      <h2>
        {resource === "api"
          ? "Chaves de API"
          : resource === "dre"
            ? "DRE e relatórios"
            : resource === "orcamento"
              ? "Orçamento"
              : "Conciliação bancária"}
      </h2>
      {link}
    </Card>
  );
}
