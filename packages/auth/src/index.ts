import { getCurrentAuthContext } from "@better-auth/core/context";
import { db } from "@gestor-financeiro/db";
import * as schema from "@gestor-financeiro/db/schema/auth";
import {
  consultaCnpj,
  conviteSocio,
  membroSocio,
  socio,
} from "@gestor-financeiro/db/schema/socios";
import { audit, recordAudit, withTenant } from "@gestor-financeiro/db/tenant";
import { env } from "@gestor-financeiro/env/server";
import { APIError, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { organization, twoFactor } from "better-auth/plugins";
import { and, eq, gt } from "drizzle-orm";
import {
  isValidCnpj,
  nomesCampoFiscal,
  normalizarCadastroFiscal,
  normalizeCnpj,
  regimesTributarios,
} from "./cnpj";
import { ac, podeConceder, roles } from "./permissions";
import { planoDaEmpresa } from "./plano-empresa";

/** The role `userId` holds in `organizationId`, "" when not a member. */
async function papelDe(organizationId: string, userId: string | null) {
  if (!userId) return "";
  const m = await db.query.member.findFirst({
    where: and(
      eq(schema.member.organizationId, organizationId),
      eq(schema.member.userId, userId),
    ),
    columns: { role: true },
  });
  return m?.role ?? "";
}

/** Only a profile within the giver's own, and admin only by an admin. */
async function conferirConcessao(
  organizationId: string,
  userId: string | null,
  papel: string,
) {
  if (!podeConceder(await papelDe(organizationId, userId), papel)) {
    throw new APIError("FORBIDDEN", {
      message: "Você só pode conceder um perfil igual ou menor que o seu.",
    });
  }
}

/** User who triggered the current better-auth endpoint (hooks only get the target). */
async function actorId() {
  const ctx = await getCurrentAuthContext().catch(() => null);
  return ctx?.context.session?.user.id ?? null;
}

function checkEmpresa(data: Record<string, unknown>) {
  const fiscal = normalizarCadastroFiscal(data);
  if (fiscal.invalido) {
    throw new APIError("BAD_REQUEST", {
      message: `${nomesCampoFiscal[fiscal.invalido]} inválido`,
    });
  }
  const out: Record<string, string | null> = { ...fiscal.valores };
  // "" or null: a business without CNPJ (it can be added later).
  if (data.cnpj === "" || data.cnpj === null) out.cnpj = null;
  else if (data.cnpj !== undefined) {
    if (typeof data.cnpj !== "string" || !isValidCnpj(data.cnpj)) {
      throw new APIError("BAD_REQUEST", { message: "CNPJ inválido" });
    }
    out.cnpj = normalizeCnpj(data.cnpj);
  }
  if (data.regimeTributario === "" || data.regimeTributario === null)
    out.regimeTributario = null;
  else if (
    data.regimeTributario !== undefined &&
    !regimesTributarios.includes(data.regimeTributario as never)
  ) {
    throw new APIError("BAD_REQUEST", {
      message: "Regime tributário inválido",
    });
  }
  return out;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

/**
 * E-mail confirmation is required only when it can be delivered: production
 * without Resend (no domain yet) lets people in unverified. Development keeps
 * it, with the link in the server log.
 * ponytail: drop the production escape once RESEND_API_KEY is set there.
 */
const verificaEmail = !!env.RESEND_API_KEY || env.NODE_ENV !== "production";

/** Sends via Resend; logs the link only in development, fails closed otherwise. */
async function deliver(input: {
  to: string;
  subject: string;
  html: string;
  link: string;
  idempotencyKey: string;
}) {
  if (!env.RESEND_API_KEY) {
    if (env.NODE_ENV === "production") {
      throw new APIError("INTERNAL_SERVER_ERROR", {
        message: "Envio de e-mail não configurado",
      });
    }
    console.warn(`[email] ${input.to}: ${input.subject} -> ${input.link}`);
    return;
  }
  const { sendEmail } = await import("@gestor-financeiro/email");
  const { link: _link, ...email } = input;
  await sendEmail(email);
}

async function sendInvitationEmail(data: {
  id: string;
  email: string;
  role: string;
  organization: { name: string };
  inviter: { user: { name: string } };
  invitation: { id: string };
}) {
  // A partner invitation is never e-mailed: its link carries a secret only
  // the admin who generated it has (socios.convidar).
  if ((data.invitation as { socio?: boolean }).socio) return;
  const link = `${env.CORS_ORIGIN}/convite/${encodeURIComponent(data.id)}`;
  await deliver({
    to: data.email,
    subject: `Convite para ${data.organization.name}`,
    html: `<p>${escapeHtml(data.inviter.user.name)} convidou você para a empresa <strong>${escapeHtml(data.organization.name)}</strong> como ${escapeHtml(data.role)}.</p><p><a href="${escapeHtml(link)}">Aceitar convite</a></p>`,
    link,
    idempotencyKey: `invite-${data.id}`,
  });
}

export function createAuth() {
  return betterAuth({
    appName: "Gestor Financeiro",
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }),
    trustedOrigins: [env.CORS_ORIGIN],
    hooks: {
      // Covers resend too: Better Auth resends before beforeCreateInvitation.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/organization/invite-member") return;
        const session = await getSessionFromCtx(ctx);
        const org =
          ctx.body?.organizationId ?? session?.session.activeOrganizationId;
        if (!session || !org) return;
        const membro = await db.$count(
          schema.member,
          and(
            eq(schema.member.organizationId, org),
            eq(schema.member.userId, session.user.id),
          ),
        );
        if (membro && (await planoDaEmpresa(org)).bloqueada) {
          throw new APIError("FORBIDDEN", {
            message: "Assinatura inativa: assine um plano para convidar",
          });
        }
      }),
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: verificaEmail,
    },
    emailVerification: {
      sendOnSignUp: verificaEmail,
      sendOnSignIn: verificaEmail,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url, token }) => {
        await deliver({
          to: user.email,
          subject: "Confirme seu e-mail",
          html: `<p>Confirme seu e-mail para acessar o Gestor Financeiro.</p><p><a href="${escapeHtml(url)}">Confirmar e-mail</a></p>`,
          link: url,
          idempotencyKey: `verify-${token}`,
        });
      },
    },
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              // Refresh token, so report exports keep working after an hour.
              accessType: "offline",
              prompt: "consent",
            },
          }
        : undefined,
    // Linking Google only adds Drive access to a signed-in user (report export);
    // the Google e-mail may differ from the login e-mail.
    account: { accountLinking: { enabled: true, allowDifferentEmails: true } },
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    advanced: {
      // On Cloudflare Workers the client IP is only in cf-connecting-ip (set
      // by Cloudflare, not the client); without it every client would share
      // one rate-limit bucket per path. Node keeps the default headers.
      ...(typeof navigator !== "undefined" &&
      navigator.userAgent === "Cloudflare-Workers"
        ? { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } }
        : {}),
      defaultCookieAttributes: {
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        httpOnly: true,
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Land on the user's first company after login.
          before: async (session) => {
            const first = await db.query.member.findFirst({
              where: eq(schema.member.userId, session.userId),
              columns: { organizationId: true },
            });
            return {
              data: {
                ...session,
                activeOrganizationId: first?.organizationId ?? null,
              },
            };
          },
        },
      },
    },
    plugins: [
      twoFactor({ issuer: "Gestor Financeiro" }),
      organization({
        ac,
        roles,
        creatorRole: "admin",
        requireEmailVerificationOnInvitation: verificaEmail,
        sendInvitationEmail,
        membershipLimit: async (_user, org) =>
          (await planoDaEmpresa(org.id)).usuarios,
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
            },
          },
          invitation: {
            additionalFields: {
              // Set by socios.convidar; see the invitation table.
              socio: {
                type: "boolean",
                required: false,
                defaultValue: false,
              },
            },
          },
        },
        organizationHooks: {
          // Members plus pending invitations fit the plan's user limit.
          // ponytail: check-then-insert outside a lock; two parallel invites can
          // reserve one seat too many, and membershipLimit still caps members.
          beforeCreateInvitation: async ({ invitation, inviter }) => {
            await conferirConcessao(
              invitation.organizationId,
              inviter.id,
              invitation.role,
            );
            const plano = await planoDaEmpresa(invitation.organizationId);
            const org = invitation.organizationId;
            const n =
              (await db.$count(
                schema.member,
                eq(schema.member.organizationId, org),
              )) +
              (await db.$count(
                schema.invitation,
                and(
                  eq(schema.invitation.organizationId, org),
                  eq(schema.invitation.status, "pending"),
                  gt(schema.invitation.expiresAt, new Date()),
                ),
              ));
            if (n >= plano.usuarios) {
              throw new APIError("FORBIDDEN", {
                message: `O plano ${plano.nome} permite ${plano.usuarios} usuários`,
              });
            }
          },
          beforeCreateOrganization: async ({ organization }) => ({
            data: { ...organization, ...checkEmpresa(organization) },
          }),
          beforeUpdateOrganization: async ({ organization, member }) => {
            const data = checkEmpresa(organization);
            // Blank only fills in later: a CNPJ or regime once set stays
            // (the ERP import and the tax files depend on them).
            if (data.cnpj === null || data.regimeTributario === null) {
              const [atual] = await db
                .select({
                  cnpj: schema.organization.cnpj,
                  regime: schema.organization.regimeTributario,
                })
                .from(schema.organization)
                .where(eq(schema.organization.id, member.organizationId));
              if (data.cnpj === null && atual?.cnpj)
                throw new APIError("BAD_REQUEST", {
                  message:
                    "Informe um CNPJ válido: ele não pode ficar em branco.",
                });
              if (data.regimeTributario === null && atual?.regime)
                throw new APIError("BAD_REQUEST", {
                  message:
                    "Escolha o regime tributário: ele não pode ficar em branco.",
                });
            }
            return { data: { ...organization, ...data } };
          },
          beforeUpdateMemberRole: async ({ member, newRole }) => {
            await conferirConcessao(
              member.organizationId,
              await actorId(),
              newRole,
            );
          },
          afterCreateOrganization: async ({ organization, user }) => {
            // The partners of the CNPJ's last lookup, if there was one.
            const [consulta] = organization.cnpj
              ? await db
                  .select({ socios: consultaCnpj.socios })
                  .from(consultaCnpj)
                  .where(eq(consultaCnpj.cnpj, organization.cnpj))
              : [];
            const socios = (consulta?.socios ?? []) as {
              nome: string;
              qualificacao: string | null;
              tipo: string;
            }[];
            // The company exists already: a failure here is logged and the
            // company goes on without partners (a retry would duplicate it).
            if (socios.length)
              await withTenant(organization.id, (tx) =>
                tx.insert(socio).values(
                  socios.map((s, ordem) => ({
                    organizationId: organization.id,
                    ordem,
                    nome: s.nome,
                    qualificacao: s.qualificacao,
                    tipo: s.tipo,
                  })),
                ),
              ).catch((e) =>
                console.error(
                  `[socios] QSA da empresa ${organization.id} não copiado: ${e instanceof Error ? e.message : e}`,
                ),
              );
            await audit({
              organizationId: organization.id,
              userId: user.id,
              action: "criar",
              entity: "empresa",
              entityId: organization.id,
              data: { name: organization.name, cnpj: organization.cnpj },
            });
          },
          afterUpdateOrganization: async ({ organization, user }) => {
            if (!organization) return;
            await audit({
              organizationId: organization.id,
              userId: user.id,
              action: "editar",
              entity: "empresa",
              entityId: organization.id,
            });
          },
          afterAddMember: async ({ member, user, organization }) => {
            await audit({
              organizationId: organization.id,
              userId: (await actorId()) ?? member.userId,
              action: "entrar",
              entity: "membro",
              entityId: member.id,
              data: { email: user.email, role: member.role },
            });
          },
          afterRemoveMember: async ({ member, user, organization }) => {
            // Whoever leaves stops being the partner they declared.
            await withTenant(organization.id, (tx) =>
              tx
                .delete(membroSocio)
                .where(eq(membroSocio.userId, member.userId)),
            );
            await audit({
              organizationId: organization.id,
              userId: await actorId(),
              action: "remover",
              entity: "membro",
              entityId: member.id,
              data: { email: user.email },
            });
          },
          afterUpdateMemberRole: async ({
            member,
            previousRole,
            user,
            organization,
          }) => {
            await audit({
              organizationId: organization.id,
              userId: await actorId(),
              action: "alterar_papel",
              entity: "membro",
              entityId: member.id,
              data: { email: user.email, de: previousRole, para: member.role },
            });
          },
          afterCreateInvitation: async ({ invitation, inviter }) => {
            await audit({
              organizationId: invitation.organizationId,
              userId: inviter.id,
              action: "convidar",
              entity: "convite",
              entityId: invitation.id,
              data: { email: invitation.email, role: invitation.role },
            });
          },
          afterCancelInvitation: async ({ invitation, cancelledBy }) => {
            await audit({
              organizationId: invitation.organizationId,
              userId: cancelledBy.id,
              action: "cancelar",
              entity: "convite",
              entityId: invitation.id,
              data: { email: invitation.email, role: invitation.role },
            });
          },
          // A partner invitation is accepted only through convite.aceitar,
          // which needs the secret of the link the admin copied: whoever
          // signs up with the invited e-mail without it is refused. The
          // profile is the one the admin gave (podeConceder on creation).
          beforeAcceptInvitation: async ({ invitation }) => {
            const [c] = await withTenant(invitation.organizationId, (tx) =>
              tx
                .select({ aceiteEm: conviteSocio.aceiteEm })
                .from(conviteSocio)
                .where(eq(conviteSocio.invitationId, invitation.id)),
            );
            // Marked on creation: refused even before convite_socio exists.
            const socio =
              (invitation as { socio?: boolean }).socio === true || !!c;
            if (socio && !c?.aceiteEm)
              throw new APIError("FORBIDDEN", {
                message: "Abra o link do convite para aceitá-lo.",
              });
          },
          // Accepting an invitation adds the member without afterAddMember.
          afterAcceptInvitation: async ({ invitation, member, user }) => {
            await withTenant(invitation.organizationId, async (tx) => {
              const [c] = await tx
                .select({ socioId: conviteSocio.socioId })
                .from(conviteSocio)
                .where(eq(conviteSocio.invitationId, invitation.id));
              if (!c?.socioId) return;
              // The invitee declares the partner the invitation was for,
              // unless someone else declared it meanwhile (the unique index):
              // then no declaration, and the admin sees who declared whom.
              const declarado =
                (
                  await tx
                    .insert(membroSocio)
                    .values({
                      organizationId: invitation.organizationId,
                      userId: user.id,
                      socioId: c.socioId,
                    })
                    .onConflictDoNothing()
                    .returning({ socioId: membroSocio.socioId })
                ).length > 0;
              await recordAudit(tx, {
                organizationId: invitation.organizationId,
                userId: user.id,
                action: "declarar",
                entity: "socio",
                entityId: c.socioId,
                data: { declarado, convite: invitation.id },
              });
            });
            await audit({
              organizationId: invitation.organizationId,
              userId: user.id,
              action: "aceitar",
              entity: "convite",
              entityId: member.id,
              data: { email: user.email, role: member.role },
            });
          },
          afterRejectInvitation: async ({ invitation, user }) => {
            await audit({
              organizationId: invitation.organizationId,
              userId: user.id,
              action: "recusar",
              entity: "convite",
              entityId: invitation.id,
              data: { email: invitation.email },
            });
          },
        },
      }),
    ],
  });
}

export const auth = createAuth();
