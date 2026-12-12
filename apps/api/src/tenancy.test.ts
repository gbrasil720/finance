// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("multi-tenancy", () => {
  let mod: Awaited<ReturnType<typeof load>>;

  async function load() {
    Object.assign(process.env, {
      DATABASE_URL: url,
      SKIP_ENV_VALIDATION: "1",
      BETTER_AUTH_SECRET: "x".repeat(32),
      BETTER_AUTH_URL: "http://localhost:3000",
      CORS_ORIGIN: "http://localhost:3001",
    });
    const { auth } = await import("@gestor-financeiro/auth");
    const { withTenant } = await import("@gestor-financeiro/db/tenant");
    const { auditLog } = await import("@gestor-financeiro/db/schema/audit");
    const { call } = await import("@orpc/server");
    const { appRouter } = await import("./router");
    const { db } = await import("@gestor-financeiro/db");
    const { user } = await import("@gestor-financeiro/db/schema/auth");
    const { eq } = await import("drizzle-orm");
    return { auth, withTenant, auditLog, call, appRouter, db, user, eq };
  }

  async function signUp(email: string) {
    const password = "senha-forte-123";
    await mod.auth.api.signUpEmail({ body: { email, password, name: email } });
    // Unverified e-mail must not be able to sign in.
    await expect(
      mod.auth.api.signInEmail({ body: { email, password } }),
    ).rejects.toThrow();
    await mod.db
      .update(mod.user)
      .set({ emailVerified: true })
      .where(mod.eq(mod.user.email, email));
    const res = await mod.auth.api.signInEmail({
      body: { email, password },
      asResponse: true,
    });
    const headers = new Headers({
      cookie: res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; "),
    });
    return headers;
  }

  const ctx = async (headers: Headers) => ({
    auth: null,
    session: await mod.auth.api.getSession({ headers }),
  });

  const run = Date.now();
  let a: Headers;
  let b: Headers;
  let orgA: string;
  let orgB: string;

  beforeAll(async () => {
    mod = await load();
    a = await signUp(`a${run}@teste.dev`);
    b = await signUp(`b${run}@teste.dev`);
    orgA = (await mod.auth.api.createOrganization({
      headers: a,
      body: {
        name: "Empresa A",
        slug: `a-${run}`,
        cnpj: "11.222.333/0001-81",
        regimeTributario: "simples",
      },
    }))!.id;
    orgB = (await mod.auth.api.createOrganization({
      headers: b,
      body: {
        name: "Empresa B",
        slug: `b-${run}`,
        cnpj: "11222333000181",
        regimeTributario: "real",
      },
    }))!.id;
  });

  test("rejects invalid CNPJ and regime", async () => {
    await expect(
      mod.auth.api.createOrganization({
        headers: a,
        body: {
          name: "X",
          slug: `x-${run}`,
          cnpj: "11.222.333/0001-82",
          regimeTributario: "simples",
        },
      }),
    ).rejects.toThrow(/CNPJ/);
    await expect(
      mod.auth.api.createOrganization({
        headers: a,
        body: {
          name: "X",
          slug: `y-${run}`,
          cnpj: "11222333000181",
          regimeTributario: "lucro-imaginario",
        },
      }),
    ).rejects.toThrow(/Regime/);
  });

  test("audit log is isolated per company", async () => {
    const rowsA = await mod.call(
      mod.appRouter.empresa.auditoria,
      {},
      { context: await ctx(a) },
    );
    expect(rowsA.length).toBeGreaterThan(0);
    expect(rowsA.every((r) => r.organizationId === orgA)).toBe(true);
    expect(rowsA[0]?.action).toBe("criar");
  });

  test("RLS blocks cross-tenant reads and writes", async () => {
    const rows = await mod.withTenant(orgA, (tx) =>
      tx.select().from(mod.auditLog),
    );
    expect(rows.every((r) => r.organizationId === orgA)).toBe(true);

    await expect(
      mod.withTenant(orgA, (tx) =>
        tx.insert(mod.auditLog).values({
          organizationId: orgB,
          userId: null,
          action: "x",
          entity: "x",
        }),
      ),
    ).rejects.toThrow();

    // append-only: no update/delete grant
    await expect(
      mod.withTenant(orgA, (tx) => tx.delete(mod.auditLog)),
    ).rejects.toThrow();
  });

  test("leitor cannot see audit; role change is audited with actor", async () => {
    const inv = await mod.auth.api.createInvitation({
      headers: a,
      body: {
        email: `b${run}@teste.dev`,
        role: "leitor",
        organizationId: orgA,
      },
    });
    await mod.auth.api.acceptInvitation({
      headers: b,
      body: { invitationId: inv.id },
    });
    await mod.auth.api.setActiveOrganization({
      headers: b,
      body: { organizationId: orgA },
    });
    await expect(
      mod.call(mod.appRouter.empresa.auditoria, {}, { context: await ctx(b) }),
    ).rejects.toThrow(/FORBIDDEN|Forbidden/i);

    const full = await mod.auth.api.getFullOrganization({
      headers: a,
      query: { organizationId: orgA },
    });
    const memberB = full!.members.find((m) => m.role === "leitor")!;
    await mod.auth.api.updateMemberRole({
      headers: a,
      body: { memberId: memberB.id, role: "financeiro", organizationId: orgA },
    });

    const rows = await mod.call(
      mod.appRouter.empresa.auditoria,
      {},
      { context: await ctx(a) },
    );
    const change = rows.find((r) => r.action === "alterar_papel");
    const sessionA = await mod.auth.api.getSession({ headers: a });
    expect(change?.userId).toBe(sessionA!.user.id);
    expect(change?.data).toEqual({
      email: `b${run}@teste.dev`,
      de: "leitor",
      para: "financeiro",
    });
    const accepted = rows.find((r) => r.action === "aceitar");
    expect(accepted?.userId).toBe(
      full?.members.find((m) => m.role !== "admin")?.userId,
    );
  });
});
