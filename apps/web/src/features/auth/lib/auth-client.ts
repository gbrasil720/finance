import { ac, roles } from "@gestor-financeiro/auth/permissions";
import { env } from "@gestor-financeiro/env/web";
import {
  organizationClient,
  twoFactorClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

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
export const authClient = createAuthClient({
  plugins: [
    organizationClient({
      ac,
      roles,
      schema: {
        organization: {
          additionalFields: {
            cnpj: { type: "string", required: false },
            regimeTributario: { type: "string", required: false },
            uf: { type: "string", required: false },
            inscricaoEstadual: { type: "string", required: false },
            codigoMunicipio: { type: "string", required: false },
            cep: { type: "string", required: false },
            endereco: { type: "string", required: false },
            numero: { type: "string", required: false },
            bairro: { type: "string", required: false },
            contadorNome: { type: "string", required: false },
            contadorCpf: { type: "string", required: false },
            contadorCrc: { type: "string", required: false },
            contadorEmail: { type: "string", required: false },
            contadorCodigoMunicipio: { type: "string", required: false },
            contaContabilReceita: { type: "string", required: false },
            contaContabilCompras: { type: "string", required: false },
            confirmacaoMetodo: {
              type: "string",
              required: false,
              input: false,
            },
            confirmadaEm: { type: "date", required: false, input: false },
            confirmadaCnpj: { type: "string", required: false, input: false },
          },
        },
      },
    }),
    twoFactorClient({
      onTwoFactorRedirect() {
        window.location.assign(`/verificar${window.location.search}`);
      },
    }),
  ],
  // better-auth derives its route-matching base from this URL's path, so the
  // public auth path must equal the server-side mount (/api/auth everywhere)
  baseURL: new URL("/api/auth", getServerUrl(env.VITE_SERVER_URL)).toString(),
});
