import { createHash, randomBytes } from "node:crypto";
import { auth } from "@gestor-financeiro/auth";
import {
  hasPermission,
  podeConceder,
  type RoleName,
  roleNames,
} from "@gestor-financeiro/auth/permissions";
import { socioConfere } from "@gestor-financeiro/auth/socios";
import { db } from "@gestor-financeiro/db";
import {
  invitation,
  member,
  organization,
  user,
} from "@gestor-financeiro/db/schema/auth";
import {
  conviteSocio,
  membroSocio,
  socio,
} from "@gestor-financeiro/db/schema/socios";
import { type Tx, withTenant } from "@gestor-financeiro/db/tenant";
import { env } from "@gestor-financeiro/env/server";
import { ORPCError } from "@orpc/server";
import { and, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import {
  orgProcedure,
  orgSemTransacao,
  permitir,
  protectedProcedure,
} from "../../index";
import { log } from "../helpers";
import { chaveSocio, tentarCpf } from "./tentativas";

const papel = z.enum(roleNames as [RoleName, ...RoleName[]]);
/** The link carries the secret; convite_socio keeps only its hash. */
const linkConvite = (id: string, token: string) =>
  `${env.CORS_ORIGIN}/convite/${encodeURIComponent(id)}?t=${token}`;
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** The company's CNPJ, the partner key's first half (see chaveSocio). */
async function cnpjDa(organizationId: string) {
  const [o] = await db
    .select({ cnpj: organization.cnpj })
    .from(organization)
    .where(eq(organization.id, organizationId));
  return o?.cnpj ?? organizationId;
}

/** Postgres unique violation: here, a partner already matched to a member. */
const duplicado = (e: unknown) => {
  const x = e as { code?: string; cause?: { code?: string } };
  return (x?.code ?? x?.cause?.code) === "23505";
};
const jaVinculado = () =>
  new ORPCError("CONFLICT", {
    message: "Este sócio já está vinculado a outro usuário.",
  });

/** Partners a person can be (PF and foreigners), with nothing to identify them. */
const publico = {
  id: socio.id,
  nome: socio.nome,
  qualificacao: socio.qualificacao,
  tipo: socio.tipo,
};

/** Partners already matched to a member: nobody else can be them. */
const vinculados = async (tx: Tx) =>
  new Set(
    (
      await tx
        .select({ id: membroSocio.socioId })
        .from(membroSocio)
        .where(eq(membroSocio.situacao, "socio"))
    ).map((r) => r.id),
  );

/** The partners not yet in the company nor invited, for the invitations step. */
async function convidaveis(tx: Tx, organizationId: string) {
  const socios = await tx.select(publico).from(socio).orderBy(socio.ordem);
  const ja = await vinculados(tx);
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
      (s) => s.tipo !== "pj" && !ja.has(s.id) && !pendentes.has(s.id),
    ),
    // A company partner gets no individual invitation; listed as a note.
    empresas: socios.filter((s) => s.tipo === "pj"),
  };
}

/**
 * A partner invitation needs the secret of its link: whoever signs up with
 * the invited e-mail without the link gets the same answer as for no
 * invitation. Undefined: not a partner invitation.
 */
async function doLink(tx: Tx, id: string, t: string | undefined) {
  const [cs] = await tx
    .select()
    .from(conviteSocio)
    .where(eq(conviteSocio.invitationId, id));
  if (cs && (!t || !cs.tokenHash || hash(t) !== cs.tokenHash)) {
    throw new ORPCError("NOT_FOUND", {
      message: "Este convite não existe mais ou já expirou.",
    });
  }
  return cs;
}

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
  if (!c || c.email.toLowerCase() !== email.toLowerCase()) {
    throw new ORPCError("NOT_FOUND", {
      message: "Este convite não existe mais ou já expirou.",
    });
  }
  return c;
}

export const sociosModule = {
  /**
   * The level-1 answer, once the company exists: a partner matched by the
   * account name and the six public CPF digits, a foreign partner (nothing
   * to match), or "não sou sócio". Once per member. The CPF is not stored.
   */
  identificar: orgProcedure
    .input(
      z.object({
        // Its place in the QSA, as the lookup listed it; null: not a partner.
        ordem: z.number().int().min(0).max(49).nullable(),
        cpf: z.string().max(20).default(""),
      }),
    )
    .handler(async ({ context, input }) => {
      const [ja] = await context.tx
        .select({ situacao: membroSocio.situacao })
        .from(membroSocio)
        .where(eq(membroSocio.userId, context.session.user.id));
      if (ja) {
        throw new ORPCError("CONFLICT", {
          message: "Você já respondeu se é sócio desta empresa.",
        });
      }
      let situacao: "socio" | "nao_socio" | "estrangeiro" = "nao_socio";
      let socioId: string | null = null;
      if (input.ordem !== null) {
        const [s] = await context.tx
          .select()
          .from(socio)
          .where(eq(socio.ordem, input.ordem));
        if (!s || s.tipo === "pj") {
          throw new ORPCError("NOT_FOUND", {
            message: "Sócio não encontrado",
          });
        }
        if ((await vinculados(context.tx)).has(s.id)) throw jaVinculado();
        if (s.tipo === "estrangeiro") situacao = "estrangeiro";
        else {
          await tentarCpf([
            `u:${context.session.user.id}`,
            chaveSocio(await cnpjDa(context.organizationId), s.ordem),
          ]);
          if (!socioConfere(s, context.session.user.name, input.cpf)) {
            throw new ORPCError("BAD_REQUEST", {
              message:
                "O nome da conta ou o CPF não confere. Confira o sócio selecionado.",
            });
          }
          situacao = "socio";
        }
        socioId = s.id;
      }
      await context.tx
        .insert(membroSocio)
        .values({
          organizationId: context.organizationId,
          userId: context.session.user.id,
          socioId,
          situacao,
        })
        .catch((e) => {
          throw duplicado(e) ? jaVinculado() : e;
        });
      await log(context, "identificar", "socio", socioId ?? "", {
        situacao,
      });
      return { situacao };
    }),

  /** The partners left to invite and the profiles this person can give. */
  convidaveis: orgProcedure
    .use(permitir({ invitation: ["create"] }))
    .handler(async ({ context }) => ({
      ...(await convidaveis(context.tx, context.organizationId)),
      papeis: roleNames.filter((r) => podeConceder(context.member.role, r)),
    })),

  /**
   * Better Auth invitations for the partners, one link each to copy: no
   * e-mail goes out in production. A company partner gets none.
   */
  convidar: orgSemTransacao
    .use(permitir({ invitation: ["create"] }))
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
        const convite = await auth.api.createInvitation({
          headers: new Headers(context.headers),
          body: { email: c.email, role: c.papel },
        });
        const token = randomBytes(24).toString("base64url");
        try {
          await withTenant(context.organizationId, (tx) =>
            tx.insert(conviteSocio).values({
              invitationId: convite.id,
              organizationId: context.organizationId,
              socioId: c.socioId,
              papel: c.papel,
              tokenHash: hash(token),
            }),
          );
        } catch (e) {
          // Never leave a Better Auth invitation with the offered profile
          // and no partner check behind it.
          await auth.api.cancelInvitation({
            headers: new Headers(context.headers),
            body: { invitationId: convite.id },
          });
          throw e;
        }
        links.push({
          ...c,
          id: convite.id,
          link: linkConvite(convite.id, token),
        });
      }
      return links;
    }),

  /**
   * What the panel shows about partners: for whoever manages members, the
   * people who entered as leitor through a partner invitation without a
   * match; for whoever invites, whether partners are left; for whoever came
   * in through a partner invitation, that their access is shown.
   */
  painel: orgProcedure.handler(async ({ context }) => {
    const gerir = hasPermission(context.member.role, { member: ["update"] });
    const convidar = hasPermission(context.member.role, {
      invitation: ["create"],
    });
    const avisos = gerir
      ? await context.tx
          .select({
            userId: membroSocio.userId,
            nome: user.name,
            situacao: membroSocio.situacao,
            papel: membroSocio.papel,
          })
          .from(membroSocio)
          .innerJoin(user, eq(user.id, membroSocio.userId))
          .where(
            and(
              isNull(membroSocio.revisadoEm),
              ne(membroSocio.situacao, "socio"),
              ne(membroSocio.situacao, "nao_socio"),
            ),
          )
      : [];
    // Someone removed since then needs no review.
    const membros = new Set(
      avisos.length
        ? (
            await db
              .select({ id: member.userId })
              .from(member)
              .where(eq(member.organizationId, context.organizationId))
          ).map((m) => m.id)
        : [],
    );
    const [meu] = await context.tx
      .select({
        papel: membroSocio.papel,
        revisado: membroSocio.revisadoEm,
      })
      .from(membroSocio)
      .where(eq(membroSocio.userId, context.session.user.id));
    return {
      avisos: avisos.filter((a) => membros.has(a.userId)),
      convidar:
        convidar &&
        (await convidaveis(context.tx, context.organizationId)).pessoas.length >
          0,
      // Only for who came in through a partner invitation.
      acesso: meu?.papel ? { revisado: !!meu.revisado } : null,
    };
  }),

  /**
   * The admin's answer to a partner who entered as leitor: keep it, or give
   * the profile the invitation offered (after checking with the person).
   */
  revisar: orgSemTransacao
    .use(permitir({ member: ["update"] }))
    .input(z.object({ userId: z.string().max(64), conceder: z.boolean() }))
    .handler(async ({ context, input }) => {
      const [pendente] = await withTenant(context.organizationId, (tx) =>
        tx
          .select({ papel: membroSocio.papel })
          .from(membroSocio)
          .where(
            and(
              eq(membroSocio.userId, input.userId),
              isNull(membroSocio.revisadoEm),
              ne(membroSocio.situacao, "socio"),
            ),
          ),
      );
      // Better Auth's table, outside the tenant role's grants.
      const [m] = await db
        .select({ id: member.id })
        .from(member)
        .where(
          and(
            eq(member.organizationId, context.organizationId),
            eq(member.userId, input.userId),
          ),
        );
      const v =
        pendente?.papel && m ? { papel: pendente.papel, memberId: m.id } : null;
      if (!v?.papel) {
        throw new ORPCError("NOT_FOUND", {
          message: "Nada a revisar para este membro.",
        });
      }
      // Through Better Auth: its permission checks, the profile rule and
      // the audit of the change.
      if (input.conceder)
        await auth.api.updateMemberRole({
          headers: new Headers(context.headers),
          body: { memberId: v.memberId, role: v.papel as RoleName },
        });
      await withTenant(context.organizationId, async (tx) => {
        await tx
          .update(membroSocio)
          .set({ revisadoEm: new Date() })
          .where(eq(membroSocio.userId, input.userId));
        await log({ ...context, tx }, "revisar", "membro", v.memberId, {
          conceder: input.conceder,
          papel: input.conceder ? v.papel : "leitor",
        });
      });
      return { role: input.conceder ? v.papel : "leitor" };
    }),
};

export const conviteModule = {
  /**
   * The invitation as its recipient sees it before accepting: the company,
   * the profile and, for a partner invitation, the partners to choose from.
   * Names and qualifications only, never the CPF digits; only to the
   * invited account, only while the invitation is valid.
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
        const socioConvite = await doLink(tx, c.id, input.t);
        const ja = await vinculados(tx);
        const socios = socioConvite
          ? (
              await tx
                .select(publico)
                .from(socio)
                .where(ne(socio.tipo, "pj"))
                .orderBy(socio.ordem)
            ).filter((s) => !ja.has(s.id))
          : null;
        return {
          organizacao: org?.name ?? "",
          organizationId: c.organizationId,
          papel: c.role ?? "leitor",
          socios,
        };
      });
    }),

  /**
   * Accepts a partner invitation: the server checks the chosen partner
   * against the stored QSA (account name and six public CPF digits), then
   * accepts through Better Auth, whose hook keeps the profile only on a
   * match. Needs the link's secret; capped per person, per invitation and
   * per partner; the CPF is not stored.
   */
  aceitar: protectedProcedure
    .input(
      z.object({
        id: z.string().max(64),
        t: z.string().max(64),
        socioId: z.uuid(),
        cpf: z.string().max(20).default(""),
      }),
    )
    .handler(async ({ context, input }) => {
      const c = await conviteValido(input.id, context.session.user.email);
      const { cs, s } = await withTenant(c.organizationId, async (tx) => {
        const cs = await doLink(tx, c.id, input.t);
        const [s] = await tx
          .select()
          .from(socio)
          .where(eq(socio.id, input.socioId));
        if (!s || s.tipo === "pj" || !cs) {
          throw new ORPCError("NOT_FOUND", {
            message: "Sócio não encontrado",
          });
        }
        return { cs, s };
      });
      if (s.tipo === "pf")
        await tentarCpf([
          `u:${context.session.user.id}`,
          `c:${c.id}`,
          chaveSocio(await cnpjDa(c.organizationId), s.ordem),
        ]);
      const resultado = await withTenant(c.organizationId, async (tx) => {
        // Only the partner the invitation was made for can match.
        const r =
          cs.socioId !== s.id
            ? ("divergente" as const)
            : s.tipo === "estrangeiro"
              ? ("estrangeiro" as const)
              : !(await vinculados(tx)).has(s.id) &&
                  socioConfere(s, context.session.user.name, input.cpf)
                ? ("confere" as const)
                : ("divergente" as const);
        await tx
          .update(conviteSocio)
          .set({ escolhidoId: s.id, resultado: r })
          .where(eq(conviteSocio.invitationId, c.id));
        return r;
      });
      const aceito = await auth.api.acceptInvitation({
        headers: new Headers(context.headers),
        body: { invitationId: c.id },
      });
      return {
        resultado,
        papel: aceito?.member.role ?? "leitor",
        organizationId: c.organizationId,
      };
    }),
};
