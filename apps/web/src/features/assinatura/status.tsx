import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { client } from "@/utils/orpc";
import { daysLeft } from "./model";

const workspace = getRouteApi("/_auth");
export function useSubscription() {
  const { active } = workspace.useRouteContext();
  return useQuery({
    queryKey: ["assinatura", active?.id],
    queryFn: () => client.assinatura.status(),
    enabled: !!active,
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
