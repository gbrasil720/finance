// Integration test: needs a migrated Postgres. BrasilAPI is mocked.
// Fictitious CPFs: 000.123.456-01 (Ana), 000.654.321-93 (Bruno).
import { membroSocio, tentativaCpf } from "@gestor-financeiro/db/schema/socios";
import { like } from "drizzle-orm";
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
  // A malformed mask: no digits kept.
  { identificador_de_socio: 2, nome_socio: "X", cnpj_cpf_do_socio: "123" },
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

  beforeAll(async () => {
    mod = await loadApp(url as string);
    // The per-partner cap lasts a day and the CNPJ is fixed: start clean.
    await mod.db
      .delete(tentativaCpf)
      .where(like(tentativaCpf.chave, `s:${cnpj}:%`));
    ana = await mod.signUp(`${run}-ana@teste.dev`, "Ána  MARTINS");
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ razao_social: "ALFA LTDA", qsa }), {
          headers: { "content-type": "application/json" },
        }),
    );
  });

  test("the lookup lists the partners with only the six public digits", async () => {
    const d = await call<{ socios: unknown[] }>(
      r().empresa.consultarCnpj,
      { cnpj },
      ana,
    );
    expect(d.socios).toEqual([
      {
        nome: "Ana Martins",
        qualificacao: "Sócio-Administrador",
        cpf: "***123456**",
        tipo: "pf",
      },
      {
        nome: "Bruno Lima",
        qualificacao: "Sócio",
        cpf: "***654321**",
        tipo: "pf",
      },
      {
        nome: "Beta Participacoes Ltda",
        qualificacao: "Sócio",
        cpf: null,
        tipo: "pj",
      },
      {
        nome: "John Smith",
        qualificacao: "Sócio",
        cpf: null,
        tipo: "estrangeiro",
      },
      { nome: "X", qualificacao: null, cpf: null, tipo: "pf" },
    ]);
  });

  test("before the company: name and six digits checked, tries capped", async () => {
    const pre = await mod.signUp(`${run}-pre@teste.dev`, "Ana Martins");
    const conferir = (ordem: number, cpf: string, h = pre) =>
      call<{ confere: boolean }>(
        r().empresa.conferirSocio,
        { cnpj, ordem, cpf },
        h,
      );
    expect(await conferir(0, "000.123.456-01")).toEqual({ confere: true });
    expect(await conferir(0, "000.123.456-00")).toEqual({ confere: false });
    // Bruno's digits, Ana's account: the name does not match.
    expect(await conferir(1, "000.654.321-93")).toEqual({ confere: false });
    await expect(conferir(2, "000.123.456-01")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    // The cap is per partner across accounts: free accounts do not add
    // tries on the same partner's three unknown digits.
    const [a, b, c] = await Promise.all(
      ["a", "b", "c"].map((k) => mod.signUp(`${run}-lim${k}@teste.dev`, "X")),
    );
    for (let i = 0; i < 3; i++) await conferir(4, "000.000.000-00", a);
    for (let i = 0; i < 2; i++) await conferir(4, "000.000.000-00", b);
    await expect(conferir(4, "000.000.000-00", c)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: "Não foi possível conferir o CPF agora. Tente mais tarde.",
    });
  });

  test("the company keeps the QSA; the operator says who they are once", async () => {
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
      "X",
    ]);
    expect(empresas.map((p) => p.nome)).toEqual(["Beta Participacoes Ltda"]);
    expect(papeis).toEqual(["admin", "financeiro", "aprovador", "leitor"]);
    // No CPF digits reach the page.
    expect(JSON.stringify(pessoas)).not.toContain("123456");

    await expect(
      call(r().socios.identificar, { ordem: 0, cpf: "00065432193" }, ana),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      await call(
        r().socios.identificar,
        { ordem: 0, cpf: "000.123.456-01" },
        ana,
      ),
    ).toEqual({ situacao: "socio" });
    await expect(
      call(r().socios.identificar, { ordem: null }, ana),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const left = await call<{ pessoas: { nome: string }[] }>(
      r().socios.convidaveis,
      {},
      ana,
    );
    expect(left.pessoas.map((p) => p.nome)).not.toContain("Ana Martins");
  });

  test("invitations: a match keeps the profile, a mismatch enters as leitor", async () => {
    const { pessoas } = await call<{ pessoas: { id: string; nome: string }[] }>(
      r().socios.convidaveis,
      {},
      ana,
    );
    const de = (nome: string) => pessoas.find((p) => p.nome === nome)?.id;
    const emails = {
      bruno: `${run}-bruno@teste.dev`,
      john: `${run}-john@teste.dev`,
      x: `${run}-x@teste.dev`,
    };
    const links = await call<{ id: string; link: string; socioId: string }[]>(
      r().socios.convidar,
      {
        convites: [
          { socioId: de("Bruno Lima"), email: emails.bruno, papel: "admin" },
          {
            socioId: de("John Smith"),
            email: emails.john,
            papel: "financeiro",
          },
          { socioId: de("X"), email: emails.x, papel: "aprovador" },
        ],
      },
      ana,
    );
    // The link carries the secret; only its hash is kept.
    expect(links[0]?.link).toMatch(
      new RegExp(
        `^http://localhost:3001/convite/${links[0]?.id}\\?t=[\\w-]{32}$`,
      ),
    );
    const t = links.map((l) => new URL(l.link).searchParams.get("t") ?? "");
    // One invitation per partner per call.
    await expect(
      call(
        r().socios.convidar,
        {
          convites: [
            { socioId: de("X"), email: `${run}-d1@teste.dev`, papel: "leitor" },
            { socioId: de("X"), email: `${run}-d2@teste.dev`, papel: "leitor" },
          ],
        },
        ana,
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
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

    // Only the invited account sees the invitation, without CPF digits.
    const bruno = await mod.signUp(emails.bruno, "Bruno Lima");
    const intruso = await mod.signUp(`${run}-int@teste.dev`, "Bruno Lima");
    const [b, j, x] = links.map((l) => l.id);
    await expect(
      call(r().convite.ver, { id: b, t: t[0] }, intruso),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // The invited e-mail without the link's secret sees nothing either.
    for (const sem of [undefined, "x", t[1]])
      await expect(
        call(r().convite.ver, { id: b, t: sem }, bruno),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const visto = await call<{ socios: { nome: string }[]; papel: string }>(
      r().convite.ver,
      { id: b, t: t[0] },
      bruno,
    );
    expect(visto.papel).toBe("admin");
    // Ana is matched to a member already: she is not offered.
    expect(visto.socios.map((s) => s.nome)).toEqual([
      "Bruno Lima",
      "John Smith",
      "X",
    ]);
    expect(JSON.stringify(visto)).not.toMatch(/123456|654321|\*\*\*/);

    expect(
      await call(
        r().convite.aceitar,
        { id: b, t: t[0], socioId: de("Bruno Lima"), cpf: "000.654.321-93" },
        bruno,
      ),
    ).toMatchObject({ resultado: "confere", papel: "admin" });

    // A foreigner has no CPF to match: leitor until an admin reviews.
    const john = await mod.signUp(emails.john, "John Smith");
    expect(
      await call(
        r().convite.aceitar,
        { id: j, t: t[1], socioId: de("John Smith") },
        john,
      ),
    ).toMatchObject({ resultado: "estrangeiro", papel: "leitor" });

    // Signing up with the invited e-mail and accepting through Better Auth,
    // without the link: refused, not let in as leitor.
    const xh = await mod.signUp(emails.x, "X");
    await expect(
      mod.auth.api.acceptInvitation({
        headers: xh,
        body: { invitationId: x as string },
      }),
    ).rejects.toThrow("Abra o link do convite para aceitá-lo.");
    await expect(
      call(r().convite.aceitar, { id: x, t: t[0], socioId: de("X") }, xh),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Another partner than the invitation's: no match, leitor.
    expect(
      await call(
        r().convite.aceitar,
        { id: x, t: t[2], socioId: de("Bruno Lima"), cpf: "000.654.321-93" },
        xh,
      ),
    ).toMatchObject({ resultado: "divergente", papel: "leitor" });

    const painel = await call<{
      avisos: { nome: string; papel: string; situacao: string }[];
    }>(r().socios.painel, {}, ana);
    expect(painel.avisos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          nome: "John Smith",
          papel: "financeiro",
          situacao: "estrangeiro",
        }),
        expect.objectContaining({
          nome: "X",
          papel: "aprovador",
          situacao: "divergente",
        }),
      ]),
    );
    expect(
      await call<{ acesso: unknown }>(r().socios.painel, {}, john),
    ).toMatchObject({ acesso: { revisado: false }, avisos: [] });

    // The admin gives the offered profile after checking with the person.
    const johnId = (
      await mod.db
        .select({ id: mod.user.id })
        .from(mod.user)
        .where(mod.eq(mod.user.email, emails.john))
    )[0]?.id;
    await expect(
      call(r().socios.revisar, { userId: johnId, conceder: true }, john),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      await call(r().socios.revisar, { userId: johnId, conceder: true }, ana),
    ).toEqual({ role: "financeiro" });
    const depois = await call<{ avisos: { nome: string }[] }>(
      r().socios.painel,
      {},
      ana,
    );
    expect(depois.avisos.map((a) => a.nome)).toEqual(["X"]);

    // A leitor gives no profile at all, let alone one above their own.
    await expect(
      call(
        r().socios.convidar,
        {
          convites: [
            { socioId: de("X"), email: `${run}-y@teste.dev`, papel: "admin" },
          ],
        },
        xh,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      mod.auth.api.createInvitation({
        headers: xh,
        body: { email: `${run}-z@teste.dev`, role: "admin" },
      }),
    ).rejects.toThrow();

    // One member per matched partner, whatever the path.
    await expect(
      mod.withTenant(orgId, (tx) =>
        tx
          .update(membroSocio)
          .set({ situacao: "socio", socioId: de("Bruno Lima") })
          .where(mod.eq(membroSocio.userId, johnId as string)),
      ),
    ).rejects.toThrow();

    // Every step is in the audit, with no CPF.
    const linhas = await mod.withTenant(orgId, (tx) =>
      tx
        .select({ action: mod.auditLog.action, data: mod.auditLog.data })
        .from(mod.auditLog),
    );
    const acoes = linhas.map((l) => l.action);
    for (const a of [
      "identificar",
      "convidar",
      "aceitar",
      "conferir_socio",
      "revisar",
    ])
      expect(acoes).toContain(a);
    expect(JSON.stringify(linhas)).not.toMatch(/000\.?123|000\.?654/);
  });
});
