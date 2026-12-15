import {
  isValidCnpj,
  isValidMunicipioIbge,
  normalizeCnpj,
  ufs,
} from "@gestor-financeiro/auth/cnpj";
import { auditLog } from "@gestor-financeiro/db/schema/audit";
import { user } from "@gestor-financeiro/db/schema/auth";
import { env } from "@gestor-financeiro/env/server";
import { ORPCError } from "@orpc/server";
import { desc, eq, lt } from "drizzle-orm";
import { z } from "zod";
import { can, protectedProcedure } from "../../index";

// ponytail: in-memory, per instance; move to Redis/Postgres if we scale out.
const lookups = new Map<string, number[]>();
function allowLookup(userId: string, limit = 10, windowMs = 60_000) {
  const now = Date.now();
  const recent = (lookups.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) return false;
  recent.push(now);
  lookups.set(userId, recent);
  return true;
}

/** Text from outside: control characters out, trimmed, capped at `max`. */
const texto = (max: number) =>
  z
    .string()
    .transform((v) =>
      v
        .replace(/[|\p{Cc}]/gu, " ")
        .trim()
        .slice(0, max),
    )
    .nullish()
    .catch(null)
    .transform((v) => v || null);
const numero = z.coerce.number().int().nullish().catch(null);

/** The BrasilAPI fields we read; anything malformed reads as missing. */
const respostaBrasilApi = z.object({
  razao_social: texto(150),
  nome_fantasia: texto(150),
  opcao_pelo_simples: z.boolean().nullish().catch(null),
  opcao_pelo_mei: z.boolean().nullish().catch(null),
  cnae_fiscal: numero,
  cnae_fiscal_descricao: texto(200),
  porte: texto(40),
  descricao_tipo_de_logradouro: texto(20),
  logradouro: texto(60),
  numero: texto(10),
  bairro: texto(60),
  municipio: texto(60),
  uf: texto(2),
  cep: texto(9),
  codigo_municipio_ibge: numero,
  data_inicio_atividade: texto(10),
  descricao_situacao_cadastral: texto(20),
});

/** "4712100" → "4712-1/00", the way the CNAE is written. */
const cnaeFormatado = (n: number | null | undefined) => {
  const s = n ? String(n).padStart(7, "0") : "";
  return /^\d{7}$/.test(s) ? `${s.slice(0, 4)}-${s[4]}/${s.slice(5)}` : null;
};
/** "RUA DAS VELAS" → "Rua das Velas", for places the Receita writes in caps. */
const titulo = (v: string | null) =>
  v
    ? v
        .toLowerCase()
        .replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase())
        .replace(/(?<= )(D[aeo]s?|E)(?= )/g, (c) => c.toLowerCase())
    : null;

/** Company-type suffixes as they are written, whatever the case. */
const siglas: Record<string, string> = {
  ltda: "Ltda",
  "ltda.": "Ltda.",
  me: "ME",
  epp: "EPP",
  eireli: "EIRELI",
  "s.a.": "S.A.",
  "s.a": "S.A.",
  sa: "S.A.",
  "s/a": "S/A",
  "s/s": "S/S",
};
/** "ALFA COMERCIO LTDA - ME" → "Alfa Comercio Ltda - ME". */
const nomeEmpresa = (v: string | null) =>
  titulo(v)
    ?.split(" ")
    .map((w) => siglas[w.toLowerCase()] ?? w)
    .join(" ") ?? "";

/**
 * The lookup as the first steps show it, every field optional. Null when the
 * answer is not an object at all (an array, a string).
 */
export function dadosCnpj(cnpj: string, bruto: unknown) {
  const lido = respostaBrasilApi.safeParse(bruto);
  if (!lido.success) return null;
  const d = lido.data;
  const porte = d.porte?.toUpperCase() ?? "";
  const ibge = d.codigo_municipio_ibge ? String(d.codigo_municipio_ibge) : "";
  const uf = d.uf?.toUpperCase() ?? "";
  const cep = d.cep?.replace(/\D/g, "") ?? "";
  const rua = [d.descricao_tipo_de_logradouro, d.logradouro]
    .filter(Boolean)
    .join(" ")
    .slice(0, 60);
  return {
    cnpj,
    razaoSocial: nomeEmpresa(d.razao_social),
    nomeFantasia: nomeEmpresa(d.nome_fantasia),
    regimeSugerido: d.opcao_pelo_mei
      ? ("mei" as const)
      : d.opcao_pelo_simples
        ? ("simples" as const)
        : null,
    porte: porte.includes("MICRO")
      ? ("micro" as const)
      : porte.includes("PEQUENO")
        ? ("pequeno" as const)
        : porte.includes("DEMAIS")
          ? ("demais" as const)
          : null,
    cnae: cnaeFormatado(d.cnae_fiscal),
    atividade: d.cnae_fiscal_descricao,
    endereco: {
      logradouro: titulo(rua || null),
      numero: d.numero,
      bairro: titulo(d.bairro),
      municipio: titulo(d.municipio),
      uf: ufs.includes(uf) ? uf : null,
      cep: cep.length === 8 ? cep : null,
      codigoMunicipio: isValidMunicipioIbge(ibge) ? ibge : null,
    },
    abertura: /^\d{4}-\d{2}-\d{2}$/.test(d.data_inicio_atividade ?? "")
      ? d.data_inicio_atividade
      : null,
    situacao: titulo(d.descricao_situacao_cadastral),
  };
}

const consultarCnpj = protectedProcedure
  .input(z.object({ cnpj: z.string().max(32) }))
  .handler(async ({ context, input }) => {
    if (!allowLookup(context.session.user.id)) {
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: "Muitas consultas. Aguarde um minuto.",
      });
    }
    if (!isValidCnpj(input.cnpj)) {
      throw new ORPCError("BAD_REQUEST", { message: "CNPJ inválido" });
    }
    const cnpj = normalizeCnpj(input.cnpj);
    const res = await fetch(
      `${env.BRASILAPI_URL ?? "https://brasilapi.com.br/api"}/cnpj/v1/${cnpj}`,
      {
        signal: AbortSignal.timeout(8000),
      },
    ).catch(() => null);
    if (res?.status === 404) {
      throw new ORPCError("NOT_FOUND", { message: "CNPJ não encontrado" });
    }
    const dados = res?.ok
      ? dadosCnpj(cnpj, await res.json().catch(() => null))
      : null;
    if (!dados) {
      // Timeout, outage or garbage: the person fills the data by hand.
      throw new ORPCError("SERVICE_UNAVAILABLE", {
        message: "A BrasilAPI não respondeu à consulta do CNPJ.",
      });
    }
    return dados;
  });

const auditoria = can({ auditoria: ["ver"] })
  .input(
    z.object({
      antesDe: z.coerce.date().optional(),
      limite: z.number().int().min(1).max(100).default(50),
    }),
  )
  .handler(({ context, input }) =>
    // RLS restricts rows to the active company.
    context.tx
      .select({
        id: auditLog.id,
        organizationId: auditLog.organizationId,
        userId: auditLog.userId,
        action: auditLog.action,
        entity: auditLog.entity,
        entityId: auditLog.entityId,
        data: auditLog.data,
        createdAt: auditLog.createdAt,
        userName: user.name,
        userEmail: user.email,
      })
      .from(auditLog)
      .leftJoin(user, eq(user.id, auditLog.userId))
      .where(input.antesDe ? lt(auditLog.createdAt, input.antesDe) : undefined)
      .orderBy(desc(auditLog.createdAt))
      .limit(input.limite),
  );

export const empresaModule = { consultarCnpj, auditoria };
