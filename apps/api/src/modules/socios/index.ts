import { createHash, randomBytes } from "node:crypto";
import { auth, conviteComLink, enviarConvite } from "@gestor-financeiro/auth";
import {
  hasPermission,
  podeConceder,
  type RoleName,
  roleNames,
} from "@gestor-financeiro/auth/permissions";
import { db } from "@gestor-financeiro/db";
import {
  invitation,
  organization,
  user,
} from "@gestor-financeiro/db/schema/auth";
import {
  conviteSocio,
  membroSocio,
  socio,
} from "@gestor-financeiro/db/schema/socios";
import { recordAudit, type Tx, withTenant } from "@gestor-financeiro/db/tenant";
import { env } from "@gestor-financeiro/env/server";
import { ORPCError } from "@orpc/server";
import { and, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import {
  confirmada,
  orgProcedure,
  orgSemTransacao,
  permitir,
  protectedProcedure,
} from "../../index";
import { log } from "../helpers";

const papel = z.enum(roleNames as [RoleName, ...RoleName[]]);
/**
 * The link carries the secret in its fragment, which never reaches a server
 * (access logs, proxies); convite_socio keeps only its hash.
 */
const linkConvite = (id: string, token: string) =>
  `${env.CORS_ORIGIN}/convite/${encodeURIComponent(id)}#t=${token}`;
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** Postgres unique violation: here, a partner someone already declared. */
const duplicado = (e: unknown) => {
  const x = e as { code?: string; cause?: { code?: string } };
  return (x?.code ?? x?.cause?.code) === "23505";
};

/** Partners a person can be (PF and foreigners): names, nothing else. */
const publico = {
  id: socio.id,
  nome: socio.nome,
  qualificacao: socio.qualificacao,
  tipo: socio.tipo,
};

/** The partners not yet declared nor invited, for the invitations step. */
async function convidaveis(tx: Tx, organizationId: string) {
  const socios = await tx.select(publico).from(socio).orderBy(socio.ordem);
  const declarados = new Set(
    (
      await tx
        .select({ id: membroSocio.socioId })
        .from(membroSocio)
        .where(isNotNull(membroSocio.socioId))
    ).map((r) => r.id),
  );
  // Better Auth's table, outside the tenant role's grants.
  const abertos = await db
    .select({ id: invitation.id })
    .from(invitation)
    .where(
      and(
        eq(invitation.organizationId, organizationId),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, new Date()),
      ),
    );
  const pendentes = new Set(
    abertos.length
      ? (
          await tx
            .select({ id: conviteSocio.socioId })
            .from(conviteSocio)
            .where(
              inArray(
                conviteSocio.invitationId,
                abertos.map((i) => i.id),
              ),
            )
        ).map((r) => r.id)
      : [],
  );
  return {
    pessoas: socios.filter(
      (s) => s.tipo !== "pj" && !declarados.has(s.id) && !pendentes.has(s.id),
    ),
    // A company partner gets no individual invitation; listed as a note.
    empresas: socios.filter((s) => s.tipo === "pj"),
  };
}

const naoExiste = () =>
  new ORPCError("NOT_FOUND", {
    message: "Este convite não existe mais ou já expirou.",
  });

/** A pending, unexpired invitation addressed to the signed-in person. */
async function conviteValido(id: string, email: string) {
  const [c] = await db
    .select()
    .from(invitation)
    .where(
      and(
        eq(invitation.id, id),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, new Date()),
      ),
    );
  // Same answer for "no such invitation" and "not yours": nothing leaks.
  if (!c || c.email.toLowerCase() !== email.toLowerCase()) throw naoExiste();
  return c;
}

/**
 * Every invitation needs the secret of its link: whoever signs up with the
 * invited e-mail without the link gets the same answer as for no invitation.
 */
async function doLink(tx: Tx, id: string, t: string | undefined) {
  const [cs] = await tx
    .select()
    .from(conviteSocio)
    .where(eq(conviteSocio.invitationId, id));
  if (!cs || !t || hash(t) !== cs.tokenHash) throw naoExiste();
  return cs;
}

type CtxConvite = {
  headers: Record<string, string>;
  organizationId: string;
};

/**
 * A Better Auth invitation plus the secret of its link (convite_socio keeps
 * its hash; `socioId` null for an invitation that is not a partner's).
 * Better Auth's hooks check the profile, the plan and the confirmation.
 */
async function criarComLink(
  context: CtxConvite,
  body: { email: string; role: RoleName; socio?: boolean },
  socioId: string | null,
) {
  // The hooks refuse any invitation made outside this marker.
  const convite = await conviteComLink.run(true, () =>
    auth.api.createInvitation({
      headers: new Headers(context.headers),
      body,
    }),
  );
  const token = randomBytes(24).toString("base64url");
  try {
    await withTenant(context.organizationId, (tx) =>
      tx.insert(conviteSocio).values({
        invitationId: convite.id,
        organizationId: context.organizationId,
        socioId,
        tokenHash: hash(token),
      }),
    );
  } catch (e) {
    // Never leave a Better Auth invitation without its secret behind.
    await auth.api
      .cancelInvitation({
        headers: new Headers(context.headers),
        body: { invitationId: convite.id },
      })
      .catch((c) =>
        console.error(`[convite] ${convite.id} sem segredo, não cancelado`, c),
      );
    throw e;
  }
  return { id: convite.id, link: linkConvite(convite.id, token) };
}

/** A pending invitation of the active company. */
async function pendente(organizationId: string, id: string) {
  const [c] = await db
    .select()
    .from(invitation)
    .where(
      and(
        eq(invitation.id, id),
        eq(invitation.organizationId, organizationId),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, new Date()),
      ),
    );
  if (!c) throw naoExiste();
  return c;
}

export const sociosModule = {
  /**
   * "Qual destes sócios é você?": a declaration, not a check. It grants
   * nothing; one member per partner, and an admin can undo it. Null: "não
   * sou sócio". Once per member.
   */
  declarar: orgProcedure
    .input(
      z.object({
        // Its place in the QSA, as the lookup listed it; null: not a partner.
        ordem: z.number().int().min(0).max(49).nullable(),
      }),
    )
    .handler(async ({ context, input }) => {
      const [ja] = await context.tx
        .select({ socioId: membroSocio.socioId })
        .from(membroSocio)
        .where(eq(membroSocio.userId, context.session.user.id));
      if (ja) {
        throw new ORPCError("CONFLICT", {
          message: "Você já declarou se é sócio desta empresa.",
        });
      }
      let socioId: string | null = null;
      if (input.ordem !== null) {
        const [s] = await context.tx
          .select({ id: socio.id, tipo: socio.tipo })
          .from(socio)
          .where(eq(socio.ordem, input.ordem));
        if (!s || s.tipo === "pj") {
          throw new ORPCError("NOT_FOUND", { message: "Sócio não encontrado" });
        }
        socioId = s.id;
      }
      await context.tx
        .insert(membroSocio)
        .values({
          organizationId: context.organizationId,
          userId: context.session.user.id,
          socioId,
        })
        .catch((e) => {
          throw duplicado(e)
            ? new ORPCError("CONFLICT", {
                message: "Este sócio já foi declarado por outro usuário.",
              })
            : e;
        });
      await log(context, "declarar", "socio", socioId ?? "", {
        socio: socioId !== null,
      });
      return { socioId };
    }),

  /** The partners left to invite and the profiles this person can give. */
  convidaveis: orgProcedure
    .use(permitir({ invitation: ["create"] }))
    .handler(async ({ context }) => ({
      ...(await convidaveis(context.tx, context.organizationId)),
      papeis: roleNames.filter((r) => podeConceder(context.member.role, r)),
    })),

  /**
   * Better Auth invitations for the partners, one secret link each to copy:
   * no e-mail goes out in production, and the admin who shares the link
   * vouches for who gets it. The profile is the admin's choice, within
   * their own (podeConceder, also in the Better Auth hook). A company
   * partner gets none.
   */
  convidar: orgSemTransacao
    .use(permitir({ invitation: ["create"] }))
    .use(confirmada)
    .input(
      z.object({
        convites: z
          .array(
            z.object({
              socioId: z.uuid(),
              email: z.email("Confira o e-mail.").max(254),
              papel,
            }),
          )
          .min(1, "Informe pelo menos um e-mail para gerar o convite.")
          .max(50),
      }),
    )
    .handler(async ({ context, input }) => {
      const ids = input.convites.map((c) => c.socioId);
      if (new Set(ids).size !== ids.length) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Cada sócio recebe um convite só.",
        });
      }
      const livre = async (socioId: string) =>
        (
          await withTenant(context.organizationId, (tx) =>
            convidaveis(tx, context.organizationId),
          )
        ).pessoas.some((s) => s.id === socioId);
      const ocupado = () =>
        new ORPCError("CONFLICT", {
          message: "Um dos sócios já foi convidado ou já está na empresa.",
        });
      for (const c of input.convites) {
        if (!(await livre(c.socioId))) throw ocupado();
        if (!podeConceder(context.member.role, c.papel)) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "Você só pode conceder um perfil igual ou menor que o seu.",
          });
        }
      }
      const links = [];
      // ponytail: one by one; a failure halfway keeps the ones made, which
      // then show as invited.
      for (const c of input.convites) {
        // Again: a parallel call may have invited them meanwhile.
        if (!(await livre(c.socioId))) throw ocupado();
        // Marked as a partner's: never e-mailed (the admin copies it).
        const convite = await criarComLink(
          context,
          { email: c.email, role: c.papel, socio: true },
          c.socioId,
        );
        links.push({ ...c, ...convite });
      }
      return links;
    }),

  /** For the panel: whether partners are left to invite. */
  painel: orgProcedure.handler(async ({ context }) => ({
    convidar:
      hasPermission(context.member.role, { invitation: ["create"] }) &&
      (await convidaveis(context.tx, context.organizationId)).pessoas.length >
        0,
  })),

  /** Who declared which partner, for whoever manages members. */
  declaracoes: orgProcedure
    .use(permitir({ member: ["update"] }))
    .handler(({ context }) =>
      context.tx
        .select({
          userId: membroSocio.userId,
          nome: user.name,
          socio: socio.nome,
        })
        .from(membroSocio)
        .innerJoin(socio, eq(socio.id, membroSocio.socioId))
        .innerJoin(user, eq(user.id, membroSocio.userId))
        .orderBy(socio.ordem),
    ),

  /** Undoes a member's declaration: the partner can be declared again. */
  desfazer: orgProcedure
    .use(permitir({ member: ["update"] }))
    .input(z.object({ userId: z.string().max(64) }))
    .handler(async ({ context, input }) => {
      const [d] = await context.tx
        .delete(membroSocio)
        .where(eq(membroSocio.userId, input.userId))
        .returning({ socioId: membroSocio.socioId });
      if (!d) {
        throw new ORPCError("NOT_FOUND", { message: "Nada a desfazer." });
      }
      await log(context, "desfazer", "socio", d.socioId ?? "", {
        userId: input.userId,
      });
      return { ok: true };
    }),
};

export const conviteModule = {
  /**
   * An invitation with a secret link. E-mailed when e-mail is set up; the
   * admin can always copy the link (no e-mail in production without
   * RESEND_API_KEY: then nothing is sent, and no error).
   */
  criar: orgSemTransacao
    .use(permitir({ invitation: ["create"] }))
    .use(confirmada)
    .input(z.object({ email: z.email("Confira o e-mail.").max(254), papel }))
    .handler(async ({ context, input }) => {
      if (!podeConceder(context.member.role, input.papel)) {
        throw new ORPCError("FORBIDDEN", {
          message: "Você só pode conceder um perfil igual ou menor que o seu.",
        });
      }
      const c = await criarComLink(
        context,
        { email: input.email, role: input.papel },
        null,
      );
      const [org] = await db
        .select({ name: organization.name })
        .from(organization)
        .where(eq(organization.id, context.organizationId));
      const enviado = await enviarConvite({
        id: c.id,
        email: input.email,
        papel: input.papel,
        empresa: org?.name ?? "",
        quem: context.session.user.name,
        link: c.link,
      }).catch((e) => {
        // The invitation stands: the admin copies the link instead.
        console.error(
          `[convite] ${c.id}: e-mail não enviado: ${e instanceof Error ? e.message : e}`,
        );
        return false;
      });
      return { ...c, enviado };
    }),

  /**
   * A new secret link for a pending invitation, to copy: only its hash was
   * kept, so the old link stops working. A partner invitation keeps its
   * partner.
   */
  novoLink: orgSemTransacao
    .use(permitir({ invitation: ["create"] }))
    .use(confirmada)
    .input(z.object({ id: z.string().max(64) }))
    .handler(async ({ context, input }) => {
      const c = await pendente(context.organizationId, input.id);
      const token = randomBytes(24).toString("base64url");
      await withTenant(context.organizationId, async (tx) => {
        // Invitations made before every link had a secret get one now.
        await tx
          .insert(conviteSocio)
          .values({
            invitationId: c.id,
            organizationId: context.organizationId,
            tokenHash: hash(token),
          })
          .onConflictDoUpdate({
            target: conviteSocio.invitationId,
            set: { tokenHash: hash(token), aceiteEm: null },
          });
        await log({ ...context, tx }, "novo-link", "convite", c.id, {
          email: c.email,
        });
      });
      return { link: linkConvite(c.id, token) };
    }),

  /**
   * The invitation as its recipient sees it before accepting: the company,
   * the profile and, for a partner invitation, the partner it was made for.
   * Only to the invited account, only while valid, and for a partner
   * invitation only with the link's secret.
   */
  ver: protectedProcedure
    .input(
      z.object({ id: z.string().max(64), t: z.string().max(64).optional() }),
    )
    .handler(async ({ context, input }) => {
      const c = await conviteValido(input.id, context.session.user.email);
      return withTenant(c.organizationId, async (tx) => {
        const [org] = await db
          .select({ name: organization.name })
          .from(organization)
          .where(eq(organization.id, c.organizationId));
        const cs = await doLink(tx, c.id, input.t);
        const [s] = cs?.socioId
          ? await tx.select(publico).from(socio).where(eq(socio.id, cs.socioId))
          : [];
        return {
          organizacao: org?.name ?? "",
          organizationId: c.organizationId,
          papel: c.role ?? "leitor",
          deSocio: c.socio || !!cs.socioId,
          socio: s ?? null,
        };
      });
    }),

  /**
   * Accepts an invitation with its link's secret, through Better Auth: its
   * hook refuses an invitation not marked here, and records the declaration
   * of a partner invitation's partner, unless the person says they are not
   * that partner (`souEu` false: accepted, nothing declared).
   */
  aceitar: protectedProcedure
    .input(
      z.object({
        id: z.string().max(64),
        t: z.string().max(64),
        souEu: z.boolean().default(true),
      }),
    )
    .handler(async ({ context, input }) => {
      const c = await conviteValido(input.id, context.session.user.email);
      let socioId: string | null = null;
      // Opens the accept hook's gate for this invitation, or closes it
      // (giving the partner back when the acceptance fails).
      const marcar = (aceiteEm: Date | null) =>
        withTenant(c.organizationId, async (tx) => {
          const cs = await doLink(tx, c.id, input.t);
          if (aceiteEm) socioId = cs.socioId;
          await tx
            .update(conviteSocio)
            .set({
              aceiteEm,
              socioId: aceiteEm && !input.souEu ? null : socioId,
            })
            .where(eq(conviteSocio.invitationId, c.id));
        });
      await marcar(new Date());
      if (!input.souEu && socioId)
        await withTenant(c.organizationId, (tx) =>
          recordAudit(tx, {
            organizationId: c.organizationId,
            userId: context.session.user.id,
            action: "nao-socio",
            entity: "convite",
            entityId: c.id,
            data: { socio: socioId },
          }),
        );
      const aceito = await auth.api
        .acceptInvitation({
          headers: new Headers(context.headers),
          body: { invitationId: c.id },
        })
        .catch(async (e) => {
          // Refused (member limit…): the gate closes again.
          await marcar(null).catch((r) =>
            console.error(
              `[socios] convite ${c.id}: portão não fechado após recusa: ${r instanceof Error ? r.message : r}`,
            ),
          );
          throw e;
        });
      return {
        papel: aceito?.member.role ?? c.role,
        organizationId: c.organizationId,
      };
    }),
};
