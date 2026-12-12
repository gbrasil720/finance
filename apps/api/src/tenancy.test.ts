// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("multi-tenancy", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const signUp = (email: string) => mod.signUp(email);
  const ctx = (headers: Headers) => mod.ctx(headers);

  const run = Date.now();
  let a: Headers;
  let b: Headers;
  let orgA: string;
  let orgB: string;

  beforeAll(async () => {
    mod = await loadApp(url!);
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
