// Shared setup for integration tests (need TEST_DATABASE_URL, migrated).
import { expect } from "vitest";

export async function loadApp(url: string) {
  Object.assign(process.env, {
    DATABASE_URL: url,
    SKIP_ENV_VALIDATION: "1",
    BETTER_AUTH_SECRET: "x".repeat(32),
    BETTER_AUTH_URL: "http://localhost:3000",
    CORS_ORIGIN: "http://localhost:3001",
  });
  const { auth, conviteComLink } = await import("@gestor-financeiro/auth");
  const { withTenant } = await import("@gestor-financeiro/db/tenant");
  const { auditLog } = await import("@gestor-financeiro/db/schema/audit");
  const { call } = await import("@orpc/server");
  const { appRouter } = await import("./router");
  const { db } = await import("@gestor-financeiro/db");
  const { user } = await import("@gestor-financeiro/db/schema/auth");
  const { eq } = await import("drizzle-orm");
  const { confirmacaoProva } = await import(
    "@gestor-financeiro/db/schema/confirmacao"
  );

  /**
   * auth.api.createOrganization after a certificate check for its CNPJ (as
   * confirmacao.certificadoCadastro leaves): the company is born confirmed,
   * and tests may reuse a CNPJ other runs registered.
   */
  /** A certificate check for `cnpj`, as certificadoCadastro leaves it. */
  async function provar(
    headers: Headers,
    cnpjBruto: string | null | undefined,
  ) {
    const s = await auth.api.getSession({ headers });
    const cnpj = (cnpjBruto ?? "").replace(/\D/g, "");
    if (s && cnpj)
      await db
        .insert(confirmacaoProva)
        .values({
          userId: s.user.id,
          cnpj,
          certificado: { teste: true },
          expiraEm: new Date(Date.now() + 60_000),
        })
        .onConflictDoNothing();
  }
  const criarEmpresa = (async (args: {
    headers: Headers;
    body: { cnpj?: string | null };
  }) => {
    await provar(args.headers, args.body.cnpj);
    return auth.api.createOrganization(args as never);
  }) as unknown as typeof auth.api.createOrganization;

  const { conviteSocio } = await import("@gestor-financeiro/db/schema/socios");
  const { invitation } = await import("@gestor-financeiro/db/schema/auth");

  /**
   * auth.api.acceptInvitation as convite.aceitar does it, after the link's
   * secret was checked (the accept hook refuses an invitation without it).
   */
  const aceitarConvite = (async (args: {
    headers: Headers;
    body: { invitationId: string };
  }) => {
    const [i] = await db
      .select({ org: invitation.organizationId })
      .from(invitation)
      .where(eq(invitation.id, args.body.invitationId));
    if (i)
      await db
        .insert(conviteSocio)
        .values({
          invitationId: args.body.invitationId,
          organizationId: i.org,
          tokenHash: "teste",
          aceiteEm: new Date(),
        })
        .onConflictDoUpdate({
          target: conviteSocio.invitationId,
          set: { aceiteEm: new Date() },
        });
    return auth.api.acceptInvitation(args as never);
  }) as unknown as typeof auth.api.acceptInvitation;

  /**
   * auth.api.createInvitation as criarComLink makes it (the only path the
   * hooks allow); the link's secret is the test's business.
   */
  const convidar = ((args: Parameters<typeof auth.api.createInvitation>[0]) =>
    conviteComLink.run(true, () =>
      auth.api.createInvitation(args),
    )) as typeof auth.api.createInvitation;

  const mod = {
    aceitarConvite,
    convidar,
    auth,
    withTenant,
    auditLog,
    call,
    appRouter,
    db,
    user,
    eq,
    criarEmpresa,
    provar,
  };

  /** Signs up, checks unverified sign-in fails, verifies, returns cookie headers. */
  async function signUp(email: string, name = email) {
    const password = "senha-forte-123";
    await auth.api.signUpEmail({ body: { email, password, name } });
    await expect(
      auth.api.signInEmail({ body: { email, password } }),
    ).rejects.toThrow();
    await db
      .update(user)
      .set({ emailVerified: true })
      .where(eq(user.email, email));
    const res = await auth.api.signInEmail({
      body: { email, password },
      asResponse: true,
    });
    return new Headers({
      cookie: res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; "),
    });
  }

  const ctx = async (headers: Headers) => ({
    auth: null,
    session: await auth.api.getSession({ headers }),
    headers: Object.fromEntries(headers) as Record<string, string>,
  });

  return { ...mod, signUp, ctx };
}
