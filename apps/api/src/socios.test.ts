// Integration test: needs a migrated Postgres. BrasilAPI is mocked.
import { invitation } from "@gestor-financeiro/db/schema/auth";
import { conviteSocio, membroSocio } from "@gestor-financeiro/db/schema/socios";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

const qsa = [
  {
    identificador_de_socio: 2,
    nome_socio: "ANA MARTINS",
    qualificacao_socio: "Sócio-Administrador",
    cnpj_cpf_do_socio: "***123456**",
  },
  {
    identificador_de_socio: 2,
    nome_socio: "BRUNO LIMA",
    qualificacao_socio: "Sócio",
    cnpj_cpf_do_socio: "***654321**",
  },
  {
    identificador_de_socio: 1,
    nome_socio: "BETA PARTICIPACOES LTDA",
    qualificacao_socio: "Sócio",
    cnpj_cpf_do_socio: "11222333000181",
  },
  {
    identificador_de_socio: 3,
    nome_socio: "JOHN SMITH",
    qualificacao_socio: "Sócio",
    cnpj_cpf_do_socio: "",
  },
  { nome_socio: null },
];

describe.skipIf(!url)("sócios", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `soc${Date.now()}`;
  // Not empresa.test.ts's CNPJ: the lookup cache is shared.
  const cnpj = "12345678000195";
  let ana: Headers;
  let orgId: string;
  const call = async <O = unknown>(fn: unknown, input: unknown, h: Headers) =>
    mod.call(fn as never, input as never, {
      context: await mod.ctx(h),
    }) as Promise<O>;
  const r = () => mod.appRouter;
  const idDe = async (email: string) =>
    (
      await mod.db
        .select({ id: mod.user.id })
        .from(mod.user)
        .where(mod.eq(mod.user.email, email))
    )[0]?.id as string;

  // What the dev mailer prints instead of sending.
  const avisos = vi.spyOn(console, "warn");

  beforeAll(async () => {
    mod = await loadApp(url as string);
    ana = await mod.signUp(`${run}-ana@teste.dev`, "Ana Martins");
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ razao_social: "ALFA LTDA", qsa }), {
          headers: { "content-type": "application/json" },
        }),
    );
  });

  test("the lookup lists the partners, without any CPF digit", async () => {
    const d = await call<{ socios: unknown[] }>(
      r().empresa.consultarCnpj,
      { cnpj },
      ana,
    );
    expect(d.socios).toEqual([
      { nome: "Ana Martins", qualificacao: "Sócio-Administrador", tipo: "pf" },
      { nome: "Bruno Lima", qualificacao: "Sócio", tipo: "pf" },
      { nome: "Beta Participacoes Ltda", qualificacao: "Sócio", tipo: "pj" },
      { nome: "John Smith", qualificacao: "Sócio", tipo: "estrangeiro" },
    ]);
    expect(JSON.stringify(d.socios)).not.toMatch(/\d|\*/);
  });

  test("the company keeps the QSA; the operator declares a partner once", async () => {
    const org = await mod.auth.api.createOrganization({
      headers: ana,
      body: { name: "Alfa", slug: `${run}-alfa`, cnpj } as never,
    });
    orgId = org?.id as string;
    await mod.auth.api.setActiveOrganization({
      headers: ana,
      body: { organizationId: orgId },
    });
    const { pessoas, empresas, papeis } = await call<{
      pessoas: { id: string; nome: string }[];
      empresas: { nome: string }[];
      papeis: string[];
    }>(r().socios.convidaveis, {}, ana);
    expect(pessoas.map((p) => p.nome)).toEqual([
      "Ana Martins",
      "Bruno Lima",
      "John Smith",
    ]);
    expect(empresas.map((p) => p.nome)).toEqual(["Beta Participacoes Ltda"]);
    expect(papeis).toEqual(["admin", "financeiro", "aprovador", "leitor"]);

    // A company partner cannot be declared.
    await expect(
      call(r().socios.declarar, { ordem: 2 }, ana),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await call(r().socios.declarar, { ordem: 0 }, ana)).toMatchObject({
      socioId: expect.any(String),
    });
    await expect(
      call(r().socios.declarar, { ordem: null }, ana),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const left = await call<{ pessoas: { nome: string }[] }>(
      r().socios.convidaveis,
      {},
      ana,
    );
    expect(left.pessoas.map((p) => p.nome)).not.toContain("Ana Martins");
  });

  test("partner invitations: a secret link, the admin's profile, a declaration", async () => {
    const { pessoas } = await call<{ pessoas: { id: string; nome: string }[] }>(
      r().socios.convidaveis,
      {},
      ana,
    );
    const de = (nome: string) => pessoas.find((p) => p.nome === nome)?.id;
    const emails = {
      bruno: `${run}-bruno@teste.dev`,
      john: `${run}-john@teste.dev`,
    };
    // One invitation per partner per call.
    await expect(
      call(
        r().socios.convidar,
        {
          convites: [
            { socioId: de("John Smith"), email: emails.john, papel: "leitor" },
            { socioId: de("John Smith"), email: emails.bruno, papel: "leitor" },
          ],
        },
        ana,
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const links = await call<{ id: string; link: string }[]>(
      r().socios.convidar,
      {
        convites: [
          { socioId: de("Bruno Lima"), email: emails.bruno, papel: "admin" },
          { socioId: de("John Smith"), email: emails.john, papel: "leitor" },
        ],
      },
      ana,
    );
    // The secret goes in the fragment, which no server sees; only its
    // hash is kept.
    expect(links[0]?.link).toMatch(
      new RegExp(
        `^http://localhost:3001/convite/${links[0]?.id}#t=[\\w-]{32}$`,
      ),
    );
    const t = links.map((l) => new URL(l.link).hash.replace("#t=", ""));
    // Marked as a partner invitation from its creation, and never e-mailed.
    expect(
      (
        await mod.db
          .select({ socio: invitation.socio })
          .from(invitation)
          .where(mod.eq(invitation.id, links[0]?.id as string))
      )[0],
    ).toEqual({ socio: true });
    expect(avisos.mock.calls.flat().join("\n")).not.toContain(emails.bruno);
    const [b, j] = links.map((l) => l.id);
    // Already invited: not offered again.
    await expect(
      call(
        r().socios.convidar,
        {
          convites: [
            { socioId: de("Bruno Lima"), email: emails.bruno, papel: "leitor" },
          ],
        },
        ana,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Only the invited account sees it, and only with the link's secret.
    const bruno = await mod.signUp(emails.bruno, "Bruno Lima");
    const intruso = await mod.signUp(`${run}-int@teste.dev`, "Bruno Lima");
    await expect(
      call(r().convite.ver, { id: b, t: t[0] }, intruso),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    for (const sem of [undefined, "x", t[1]])
      await expect(
        call(r().convite.ver, { id: b, t: sem }, bruno),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const visto = await call<{
      socio: { nome: string } | null;
      papel: string;
      deSocio: boolean;
    }>(r().convite.ver, { id: b, t: t[0] }, bruno);
    expect(visto).toMatchObject({
      papel: "admin",
      deSocio: true,
      socio: { nome: "Bruno Lima" },
    });

    // The invited e-mail through Better Auth, without the link: refused.
    await expect(
      mod.auth.api.acceptInvitation({
        headers: bruno,
        body: { invitationId: b as string },
      }),
    ).rejects.toThrow("Abra o link do convite para aceitá-lo.");
    await expect(
      call(r().convite.aceitar, { id: b, t: t[1] }, bruno),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Accepting fails in Better Auth: the gate closes again.
    const recusa = vi
      .spyOn(mod.auth.api, "acceptInvitation")
      .mockRejectedValueOnce(new Error("limite"));
    await expect(
      call(r().convite.aceitar, { id: b, t: t[0] }, bruno),
    ).rejects.toThrow();
    recusa.mockRestore();
    expect(
      await mod.withTenant(orgId, (tx) =>
        tx
          .select({ aceiteEm: conviteSocio.aceiteEm })
          .from(conviteSocio)
          .where(mod.eq(conviteSocio.invitationId, b as string)),
      ),
    ).toEqual([{ aceiteEm: null }]);
    // With it: the profile the admin gave, and Bruno declared.
    expect(
      await call(r().convite.aceitar, { id: b, t: t[0] }, bruno),
    ).toMatchObject({ papel: "admin", organizationId: orgId });
    // An invited admin does not get the creator's first steps.
    expect(await call(r().onboarding.status, {}, bruno)).toMatchObject({
      criador: false,
    });
    expect(await call(r().onboarding.status, {}, ana)).toMatchObject({
      criador: true,
    });
    const john = await mod.signUp(emails.john, "John Smith");
    expect(
      await call(r().convite.aceitar, { id: j, t: t[1] }, john),
    ).toMatchObject({ papel: "leitor" });

    const declaracoes = await call<{ nome: string; socio: string }[]>(
      r().socios.declaracoes,
      {},
      ana,
    );
    expect(declaracoes.map((d) => `${d.nome}:${d.socio}`)).toEqual([
      "Ana Martins:Ana Martins",
      "Bruno Lima:Bruno Lima",
      "John Smith:John Smith",
    ]);
    expect(
      await call<{ convidar: boolean }>(r().socios.painel, {}, ana),
    ).toEqual({ convidar: false });

    // A partner invitation is refused without its link even before its
    // convite_socio row exists; a common one is still e-mailed.
    const solta = await mod.auth.api.createInvitation({
      headers: ana,
      body: { email: `${run}-solta@teste.dev`, role: "leitor", socio: true },
    });
    const solto = await mod.signUp(`${run}-solta@teste.dev`, "Solta");
    await expect(
      mod.auth.api.acceptInvitation({
        headers: solto,
        body: { invitationId: solta.id },
      }),
    ).rejects.toThrow("Abra o link do convite para aceitá-lo.");
    await mod.auth.api.createInvitation({
      headers: ana,
      body: { email: `${run}-comum@teste.dev`, role: "leitor" },
    });
    expect(avisos.mock.calls.flat().join("\n")).toContain(
      `${run}-comum@teste.dev`,
    );
    expect(avisos.mock.calls.flat().join("\n")).not.toContain(
      `${run}-solta@teste.dev: Convite`,
    );

    // One member per partner, whatever the path.
    const johnId = await idDe(emails.john);
    await expect(
      mod.withTenant(orgId, (tx) =>
        tx
          .update(membroSocio)
          .set({ socioId: de("Bruno Lima") })
          .where(mod.eq(membroSocio.userId, johnId)),
      ),
    ).rejects.toThrow();

    // A leitor undoes nothing and gives no profile above their own.
    await expect(
      call(r().socios.desfazer, { userId: johnId }, john),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      mod.auth.api.createInvitation({
        headers: john,
        body: { email: `${run}-z@teste.dev`, role: "admin" },
      }),
    ).rejects.toThrow();
    // The admin undoes John's declaration: John is offered again.
    expect(await call(r().socios.desfazer, { userId: johnId }, ana)).toEqual({
      ok: true,
    });
    const livres = await call<{ pessoas: { nome: string }[] }>(
      r().socios.convidaveis,
      {},
      ana,
    );
    expect(livres.pessoas.map((p) => p.nome)).toEqual(["John Smith"]);

    // Every step is in the audit.
    const acoes = (
      await mod.withTenant(orgId, (tx) =>
        tx.select({ action: mod.auditLog.action }).from(mod.auditLog),
      )
    ).map((l) => l.action);
    for (const a of ["declarar", "convidar", "aceitar", "desfazer"])
      expect(acoes).toContain(a);
  });
});
