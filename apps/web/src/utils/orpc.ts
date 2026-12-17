import type { AppRouterClient } from "@gestor-financeiro/api/routers/index";
import { env } from "@gestor-financeiro/env/web";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { entrarDeNovo, friendlyError } from "@/features/company/common";
import { exigiuConfirmacao } from "@/features/company/pedido-confirmacao";
import {
  ErroHttp,
  esperaConsulta,
  repetirConsulta,
  sessaoExpirada,
} from "@/utils/erros";

export function createQueryClient() {
  const client: QueryClient = new QueryClient({
    // Only reads repeat by themselves, and only on a transient failure;
    // a mutation is retried by the person, never twice behind their back.
    defaultOptions: {
      queries: { retry: repetirConsulta, retryDelay: esperaConsulta },
    },
    queryCache: new QueryCache({
      onError: (error) => {
        if (sessaoExpirada(error)) return entrarDeNovo();
        const mensagem =
          friendlyError(error) ?? "Não foi possível carregar os dados.";
        // One toast per message: ten queries failing together show one.
        toast.error(mensagem, {
          id: mensagem,
          action: {
            label: "Tentar novamente",
            // The toast stands for every query that failed with it.
            onClick: () => {
              client.refetchQueries({
                predicate: (q) => q.state.status === "error",
              });
            },
          },
        });
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (sessaoExpirada(error)) entrarDeNovo();
        exigiuConfirmacao(error);
      },
    }),
  });
  return client;
}

export const queryClient = createQueryClient();

function getServerUrl(url: string) {
  const normalized = url.endsWith("/") ? url.slice(0, -1) : url;

  if (!normalized.startsWith("/")) {
    return normalized;
  }

  if (typeof window !== "undefined") {
    return `${window.location.origin}${normalized}`;
  }

  const processEnv = (
    globalThis as {
      process?: { env?: Record<string, string | undefined> };
    }
  ).process?.env;
  const vercelUrl =
    processEnv?.VERCEL_ENV === "production"
      ? (processEnv?.VERCEL_PROJECT_PRODUCTION_URL ?? processEnv?.VERCEL_URL)
      : (processEnv?.VERCEL_URL ?? processEnv?.VERCEL_PROJECT_PRODUCTION_URL);
  if (vercelUrl) {
    const origin = vercelUrl.startsWith("http")
      ? vercelUrl
      : `https://${vercelUrl}`;
    return `${origin}${normalized}`;
  }

  return `http://localhost:3000${normalized}`;
}
export const link = new RPCLink({
  url: `${getServerUrl(env.VITE_SERVER_URL)}/rpc`,
  async fetch(url, options) {
    const res = await fetch(url, {
      ...options,
      credentials: "include",
    });
    // A gateway's error page (Cloudflare 502/503/504), not our JSON.
    if (!res.ok && !res.headers.get("content-type")?.includes("json")) {
      await res.body?.cancel();
      const espera = Number(res.headers.get("retry-after"));
      throw new ErroHttp(res.status, espera > 0 ? espera : undefined);
    }
    return res;
  },
});

export const client: AppRouterClient = createORPCClient(link);

export const orpc = createTanstackQueryUtils(client);
