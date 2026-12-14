import { createHash } from "node:crypto";
import { z } from "zod";
import { urlValida } from "../webhooks";
import { bling, type CredBling } from "./bling";
import { type CredOmie, omie } from "./omie";
import { type CredSap, sap } from "./sap";
import { type Adaptador, type Http, semBarra } from "./tipos";
import { type CredTotvs, totvs } from "./totvs";

export const erps = ["omie", "bling", "totvs", "sap"] as const;
export type Erp = (typeof erps)[number];
/**
 * Checked against the official docs only, never a live customer system:
 * they connect with payments back to the ERP off (import only) until an
 * admin checks the first import and turns them on.
 */
export const erpsBeta = ["totvs", "sap"] as const satisfies readonly Erp[];
export const ehBeta = (erp: string) =>
  (erpsBeta as readonly string[]).includes(erp);

export const nomesErp: Record<Erp, string> = {
  omie: "Omie",
  bling: "Bling",
  totvs: "TOTVS Protheus",
  sap: "SAP Business One",
};

const campo = (msg: string, max = 200) =>
  z.string().trim().min(1, msg).max(max);
// A password goes as typed: spaces can be part of it.
const senha = z.string().min(1, "Informe a senha").max(200);
const codigo = z
  .string()
  .trim()
  .regex(/^\d{0,20}$/, "Use só números")
  .optional()
  .transform((v) => v || undefined);
// The customer's own server: https and a public address (same SSRF rules
// as webhooks; checked again on every connection).
const urlServidor = z
  .string()
  .trim()
  .max(300)
  .refine(urlValida, "Use o endereço https público do servidor")
  // A base address: the adapters append paths, a ?query or #part breaks them.
  .refine((u) => !/[?#]/.test(u), "Informe só o endereço base, sem ? nem #");

/** What the admin types for each ERP. */
export const credenciaisInput = z.discriminatedUnion("erp", [
  z.object({
    erp: z.literal("omie"),
    appKey: campo("Informe a App Key", 100),
    appSecret: campo("Informe o App Secret"),
    // Required: Omie's own references disagree on whether a payment without
    // it falls back to the título's account, and it could not be tried.
    contaCorrente: z
      .string()
      .trim()
      .regex(
        /^\d{1,15}$/,
        "Informe o código da conta corrente do Omie para as baixas (só números)",
      ),
  }),
  z.object({
    erp: z.literal("bling"),
    clientId: campo("Informe o Client Id"),
    clientSecret: campo("Informe o Client Secret"),
    // Sent as a JSON number: past 2^53 it would reach Bling as another id.
    portadorId: codigo.refine(
      (v) => v === undefined || Number.isSafeInteger(Number(v)),
      "Código do portador grande demais",
    ),
  }),
  z.object({
    erp: z.literal("totvs"),
    url: urlServidor,
    usuario: campo("Informe o usuário", 100),
    senha,
  }),
  z.object({
    erp: z.literal("sap"),
    url: urlServidor,
    companyDb: campo("Informe o banco da empresa (CompanyDB)", 100),
    usuario: campo("Informe o usuário", 100),
    senha,
    contaBaixa: z
      .string()
      .trim()
      .max(30)
      .optional()
      .transform((v) => v || undefined),
  }),
]);
export type Credenciais = z.infer<typeof credenciaisInput>;

/**
 * Last 4 characters shown on the card: of the identifier (App Key, Client
 * Id, user), never of a secret or password.
 */
export function finalDe(c: Credenciais) {
  const id =
    c.erp === "omie" ? c.appKey : c.erp === "bling" ? c.clientId : c.usuario;
  return id.slice(-4);
}

/**
 * Which ERP account the credentials reach (not which secret): the same
 * account with a rotated secret keeps it, another account does not.
 */
/**
 * The same server however it is typed: host in lower case, the default
 * port dropped (URL does both). The path keeps its case: /ERP and /erp may
 * be different instances.
 */
const servidor = (url: string) => {
  const u = new URL(url);
  return `${u.origin}${semBarra(u.pathname)}`;
};

export function contaDe(c: Credenciais) {
  const id =
    c.erp === "omie"
      ? c.appKey
      : c.erp === "bling"
        ? c.clientId
        : c.erp === "sap"
          ? `${servidor(c.url)}|${c.companyDb.toLowerCase()}`
          : servidor(c.url);
  return createHash("sha256")
    .update(`${c.erp}:${id}`)
    .digest("hex")
    .slice(0, 16);
}

export function adaptador(
  c: Credenciais,
  http: Http,
  salvar: (c: Credenciais) => Promise<void>,
): Adaptador {
  switch (c.erp) {
    case "omie":
      return omie(c as CredOmie, http);
    case "bling":
      return bling(c as CredBling, http, (n) =>
        salvar({ ...n, erp: "bling" } as Credenciais),
      );
    case "totvs":
      return totvs(c as CredTotvs, http);
    case "sap":
      return sap(c as CredSap, http);
  }
}

/** Whether payments made in Konto go back to this ERP. */
export const recebeBaixas = (c: Credenciais) =>
  c.erp === "omie" || c.erp === "bling" || (c.erp === "sap" && !!c.contaBaixa);
