import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { client } from "@/utils/orpc";

const workspace = getRouteApi("/_auth");
export function useSubscription() {
  const { active } = workspace.useRouteContext();
  return useQuery({
    queryKey: ["assinatura", active?.id],
    queryFn: () => client.assinatura.status(),
    enabled: !!active,
  });
}
