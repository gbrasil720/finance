import { createHash, randomBytes } from "node:crypto";
import {
  type FalhaCertificado,
  verificarCertificado,
} from "@gestor-financeiro/auth/certificado-verificar";
import { isValidCnpj, normalizeCnpj } from "@gestor-financeiro/auth/cnpj";
import {
  confirmacaoDaEmpresa,
  confirmarEmpresa,
  provaValida,
} from "@gestor-financeiro/auth/confirmacao";
import {
  MSG_MUITAS_TENTATIVAS,
  permitirTentativa,
} from "@gestor-financeiro/auth/limite";
import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { db } from "@gestor-financeiro/db";
import {
  confirmacaoDesafio,
  confirmacaoProva,
} from "@gestor-financeiro/db/schema/confirmacao";
import { erpConexao } from "@gestor-financeiro/db/schema/integracao";
import { withTenant } from "@gestor-financeiro/db/tenant";
import { env } from "@gestor-financeiro/env/server";
import { produtos } from "@gestor-financeiro/payments/lib/abacatepay";
import { ORPCError } from "@orpc/server";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import { z } from "zod";
import {
  orgProcedure,
  orgSemTransacao,
  permitir,
  protectedProcedure,
} from "../../index";
import { log } from "../helpers";

/** Minutes a challenge lives, and a pre-creation proof. */
const VALIDADE_DESAFIO = 5 * 60_000;
const VALIDADE_PROVA = 30 * 60_000;

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Authorities trusted besides the ICP-Brasil bundle: a test CA, for the
 * tests and the E2E. Deny by default: only with ICP_TESTE=1 set explicitly,
 * outside production, and never on Workers (where the app is deployed).
 * Neither variable belongs in wrangler.jsonc.
 */
export function extras(e: Record<string, string | undefined> = process.env) {
  const worker =
    typeof navigator !== "undefined" &&
    navigator.userAgent === "Cloudflare-Workers";
  if (
    worker ||
    e.ICP_TESTE !== "1" ||
    e.NODE_ENV === "production" ||
    env.NODE_ENV === "production" ||
    !e.ICP_TESTE_PEM
  )
    return [];
  return e.ICP_TESTE_PEM.split(/(?<=-----END CERTIFICATE-----)/).filter((p) =>
    p.includes("BEGIN CERTIFICATE"),
  );
}

/** Per person: bounds certificate checks (CPU) and CNPJ probing. */
function limitar(userId: string) {
  if (!permitirTentativa(`confirmacao:${userId}`, 20))
    throw new ORPCError("TOO_MANY_REQUESTS", {
      message: MSG_MUITAS_TENTATIVAS,
    });
}

const mensagens: Record<FalhaCertificado, string> = {
  formato:
    "Não foi possível ler o certificado. Escolha o arquivo .pfx ou .p12 do e-CNPJ.",
  assinatura:
    "Não foi possível conferir a assinatura. Escolha o arquivo .pfx ou .p12 do e-CNPJ.",
  vencido: "Este certificado venceu. Escolha um certificado válido.",
  cadeia:
    "Não foi possível validar a cadeia ICP-Brasil. Escolha um certificado digital emitido por uma autoridade credenciada.",
  cnpj: "O CNPJ do certificado é diferente.",
};

const recusa = (falha: FalhaCertificado | "expirado", cnpj?: string) =>
  new ORPCError("BAD_REQUEST", {
    message:
      falha === "expirado"
        ? "A solicitação expirou. Escolha o certificado de novo."
        : falha === "cnpj" && cnpj
          ? `${mensagens.cnpj} Escolha o certificado de ${cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")}.`
          : mensagens[falha],
    data: { falha },
  });

/** A single-use challenge bound to this person and this company (or CNPJ). */
async function novoDesafio(
  userId: string,
  cnpj: string,
  organizationId: string | null,
) {
  // Old ones of anyone go: the table only holds live challenges.
  await db
    .delete(confirmacaoDesafio)
    .where(lt(confirmacaoDesafio.expiraEm, new Date()));
  const desafio = `konto:confirmar:v1:${cnpj}:${organizationId ?? "nova"}:${randomBytes(24).toString("base64url")}`;
  await db.insert(confirmacaoDesafio).values({
    nonceHash: hash(desafio),
    userId,
    organizationId,
    cnpj,
    expiraEm: new Date(Date.now() + VALIDADE_DESAFIO),
  });
  return { desafio };
}

const assinado = z.object({
  desafio: z.string().max(200),
  assinatura: z.string().max(4096),
  certificados: z.array(z.string().max(16_384)).min(1).max(10),
});

/** Takes the challenge (single use) and checks the signed certificate. */
async function conferir(
  userId: string,
  input: z.infer<typeof assinado>,
  organizationId: string | null,
) {
  const [d] = await db
    .delete(confirmacaoDesafio)
    .where(
      and(
        eq(confirmacaoDesafio.nonceHash, hash(input.desafio)),
        eq(confirmacaoDesafio.userId, userId),
        gt(confirmacaoDesafio.expiraEm, new Date()),
      ),
    )
    .returning();
  if (!d || d.organizationId !== organizationId) throw recusa("expirado");
  const r = verificarCertificado(input, { extras: extras() });
  if (!r.ok) throw recusa(r.falha, d.cnpj);
  if (r.certificado.cnpj !== d.cnpj) throw recusa("cnpj", d.cnpj);
  return r.certificado;
}

const naoConfirmou = () =>
  new ORPCError("CONFLICT", {
    message:
      "Não foi possível confirmar: o CNPJ da empresa mudou. Confira o CNPJ e tente de novo.",
  });

const admin = orgSemTransacao.use(
  permitir({ organization: ["update"] }, { mesmoBloqueada: true }),
);

const semCnpj = () =>
  new ORPCError("BAD_REQUEST", {
    message: "Informe o CNPJ da empresa antes de confirmá-la.",
  });

export const confirmacaoModule = {
  /** How and when the company was confirmed, and which ways are open. */
  status: orgProcedure.handler(async ({ context }) => ({
    confirmacao: context.empresa.confirmacao,
    cnpj: context.empresa.cnpj || null,
    // Only Bling tells the NF-e it sent from imported ones (Adaptador.
    // emitiuNota), and only plans with "api" sync. null: not offered.
    erp: !context.plano.recursos.includes("api")
      ? null
      : (await context.tx.$count(
            erpConexao,
            and(
              eq(erpConexao.organizationId, context.organizationId),
              eq(erpConexao.erp, "bling"),
              ne(erpConexao.status, "pendente"),
            ),
          ))
        ? ("conectado" as const)
        : ("conectar" as const),
    // The subscription's Pix confirms when the payer's CNPJ matches: open
    // to whoever manages the plan, while a plan is on sale.
    pix:
      !!context.empresa.cnpj &&
      hasPermission(context.member.role, { plano: ["gerenciar"] }) &&
      Object.values(produtos).some(Boolean),
  })),

  /** A challenge for the browser to sign with the company's certificate. */
  desafio: admin.handler(({ context }) => {
    limitar(context.session.user.id);
    if (!context.empresa.cnpj) throw semCnpj();
    return novoDesafio(
      context.session.user.id,
      context.empresa.cnpj,
      context.organizationId,
    );
  }),

  /** Confirms the active company with its signed challenge. */
  certificado: admin.input(assinado).handler(async ({ context, input }) => {
    limitar(context.session.user.id);
    if (!context.empresa.cnpj) throw semCnpj();
    const cert = await conferir(
      context.session.user.id,
      input,
      context.organizationId,
    );
    const novo = await confirmarEmpresa(
      context.organizationId,
      cert.cnpj,
      "certificado",
      context.session.user.id,
    );
    if (novo)
      await withTenant(context.organizationId, (tx) =>
        log(
          { ...context, tx },
          "confirmar",
          "empresa",
          context.organizationId,
          {
            metodo: "certificado",
            cnpj: cert.cnpj,
            certificado: cert,
          },
        ),
      );
    // Success only if the company is now confirmed for this CNPJ (its CNPJ
    // may have changed between the challenge and the signature).
    const agora = await confirmacaoDaEmpresa(context.organizationId);
    if (!agora) throw naoConfirmou();
    return { cnpj: cert.cnpj };
  }),

  /**
   * Before the company exists, for a CNPJ that takes a certificate (another
   * account registered it): the challenge, bound to this person and CNPJ.
   */
  desafioCadastro: protectedProcedure
    .input(z.object({ cnpj: z.string().max(32) }))
    .handler(({ context, input }) => {
      limitar(context.session.user.id);
      if (!isValidCnpj(input.cnpj))
        throw new ORPCError("BAD_REQUEST", { message: "CNPJ inválido" });
      return novoDesafio(
        context.session.user.id,
        normalizeCnpj(input.cnpj),
        null,
      );
    }),

  /**
   * The signed challenge of desafioCadastro: leaves a proof that lets this
   * person create their own company with the CNPJ, born confirmed. Grants
   * nothing over any other company.
   */
  certificadoCadastro: protectedProcedure
    .input(assinado)
    .handler(async ({ context, input }) => {
      limitar(context.session.user.id);
      const cert = await conferir(context.session.user.id, input, null);
      const valores = {
        certificado: cert,
        expiraEm: new Date(Date.now() + VALIDADE_PROVA),
      };
      await db
        .insert(confirmacaoProva)
        .values({
          userId: context.session.user.id,
          cnpj: cert.cnpj,
          ...valores,
        })
        .onConflictDoUpdate({
          target: [confirmacaoProva.userId, confirmacaoProva.cnpj],
          set: valores,
        });
      if (!(await provaValida(context.session.user.id, cert.cnpj)))
        throw naoConfirmou();
      return { cnpj: cert.cnpj };
    }),
};
