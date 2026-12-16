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
  const { auth } = await import("@gestor-financeiro/auth");
  const { withTenant } = await import("@gestor-financeiro/db/tenant");
  const { auditLog } = await import("@gestor-financeiro/db/schema/audit");
  const { call } = await import("@orpc/server");
  const { appRouter } = await import("./router");
  const { db } = await import("@gestor-financeiro/db");
  const { user } = await import("@gestor-financeiro/db/schema/auth");
  const { eq } = await import("drizzle-orm");
  const mod = { auth, withTenant, auditLog, call, appRouter, db, user, eq };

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
