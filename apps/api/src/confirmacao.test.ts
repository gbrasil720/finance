// Integration test: needs a migrated Postgres. A test CA stands in for
// ICP-Brasil (ICP_TESTE=1 and ICP_TESTE_PEM, never in production).
import { assinarDesafio } from "@gestor-financeiro/auth/certificado";
import { pkiDeTeste } from "@gestor-financeiro/auth/certificado-teste";
import { organization } from "@gestor-financeiro/db/schema/auth";
import { conviteSocio } from "@gestor-financeiro/db/schema/socios";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

/** A valid CNPJ no other test uses, so each run starts clean. */
function cnpjNovo() {
  const base = Array.from({ length: 8 }, () =>
    Math.floor(Math.random() * 10),
  ).concat([0, 0, 0, 1]);
  const dv = (n: number[]) => {
    const pesos =
      n.length === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = n.reduce((s, d, i) => s + d * (pesos[i] as number), 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(base);
  return [...base, d1, dv([...base, d1])].join("");
}

describe.skipIf(!url)("confirmação da empresa", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `conf${Date.now()}`;
  const cnpj = cnpjNovo();
  let pki: ReturnType<typeof pkiDeTeste>;
  let ana: Headers;
  let orgId: string;
  const call = async <O = unknown>(fn: unknown, input: unknown, h: Headers) =>
    mod.call(fn as never, input as never, {
      context: await mod.ctx(h),
    }) as Promise<O>;
  const r = () => mod.appRouter;
  const assinar = (desafio: string, p = pki) =>
    assinarDesafio(p.pfx.buffer as ArrayBuffer, p.senha, desafio);
  const avisos = vi.spyOn(console, "warn");

  beforeAll(async () => {
    mod = await loadApp(url as string);
    pki = pkiDeTeste(cnpj);
    process.env.ICP_TESTE = "1";
    process.env.ICP_TESTE_PEM = pki.raizPem;
    ana = await mod.signUp(`${run}-ana@teste.dev`, "Ana Martins");
    // Not through criarEmpresa: this one starts unconfirmed.
    const org = await mod.auth.api.createOrganization({
      headers: ana,
      body: { name: run, slug: run, cnpj, regimeTributario: "simples" },
    });
    orgId = org?.id as string;
  });

  test("the test CA is trusted only with ICP_TESTE=1, never in production", async () => {
    const { extras } = await import("./modules/confirmacao");
    const pem = pki.raizPem;
    expect(extras({ ICP_TESTE_PEM: pem })).toEqual([]);
    expect(
      extras({ ICP_TESTE: "1", ICP_TESTE_PEM: pem, NODE_ENV: "production" }),
    ).toEqual([]);
    expect(extras({ ICP_TESTE: "true", ICP_TESTE_PEM: pem })).toEqual([]);
    expect(extras({ ICP_TESTE: "1", ICP_TESTE_PEM: pem })).toHaveLength(1);
  });

  test("an unconfirmed company invites no one, makes no keys or webhooks", async () => {
    const recusa = { code: "FORBIDDEN", data: { confirmar: true } };
    await expect(
      call(
        r().convite.criar,
        { email: `${run}-x@teste.dev`, papel: "leitor" },
        ana,
      ),
    ).rejects.toMatchObject(recusa);
    await expect(
      call(r().integracao.chaves.criar, { nome: "ERP" }, ana),
    ).rejects.toMatchObject(recusa);
    await expect(
      call(
        r().integracao.webhooks.criar,
        { url: "https://example.com/h" },
        ana,
      ),
    ).rejects.toMatchObject(recusa);
    // Better Auth directly, any profile: refused by its own hook too.
    await expect(
      mod.convidar({
        headers: ana,
        body: { email: `${run}-y@teste.dev`, role: "leitor" },
      }),
    ).rejects.toThrow("Confirme que você representa a empresa");
    // Outside convite.criar / socios.convidar, no invitation at all: not
    // through auth.api, not through the HTTP endpoint.
    await expect(
      mod.auth.api.createInvitation({
        headers: ana,
        body: { email: `${run}-raw@teste.dev`, role: "leitor" },
      }),
    ).rejects.toThrow("Convide pela página Usuários.");
    const http = await mod.auth.handler(
      new Request("http://localhost:3000/api/auth/organization/invite-member", {
        method: "POST",
        headers: {
          ...Object.fromEntries(ana),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          email: `${run}-raw2@teste.dev`,
          role: "leitor",
        }),
      }),
    );
    expect(http.status).toBe(403);
    expect(await call(r().confirmacao.status, {}, ana)).toMatchObject({
      confirmacao: null,
      cnpj,
    });
  });

  test("the e-CNPJ confirms it: single-use challenge, same CNPJ only", async () => {
    // Under a CA we do not trust.
    const outro = pkiDeTeste(cnpjNovo());
    const d0 = await call<{ desafio: string }>(
      r().confirmacao.desafio,
      {},
      ana,
    );
    await expect(
      call(
        r().confirmacao.certificado,
        { desafio: d0.desafio, ...assinar(d0.desafio, outro) },
        ana,
      ),
    ).rejects.toMatchObject({ data: { falha: "cadeia" } });
    // Trusted, but another company's certificate.
    process.env.ICP_TESTE_PEM = `${pki.raizPem}\n${outro.raizPem}`;
    const d1 = await call<{ desafio: string }>(
      r().confirmacao.desafio,
      {},
      ana,
    );
    await expect(
      call(
        r().confirmacao.certificado,
        { desafio: d1.desafio, ...assinar(d1.desafio, outro) },
        ana,
      ),
    ).rejects.toMatchObject({ data: { falha: "cnpj" } });
    process.env.ICP_TESTE_PEM = pki.raizPem;

    const { desafio } = await call<{ desafio: string }>(
      r().confirmacao.desafio,
      {},
      ana,
    );
    // Someone else cannot use Ana's challenge.
    const bia = await mod.signUp(`${run}-bia@teste.dev`);
    await expect(
      call(
        r().confirmacao.certificadoCadastro,
        { desafio, ...assinar(desafio) },
        bia,
      ),
    ).rejects.toMatchObject({ data: { falha: "expirado" } });
    expect(
      await call(
        r().confirmacao.certificado,
        { desafio, ...assinar(desafio) },
        ana,
      ),
    ).toEqual({ cnpj });
    // Used once.
    await expect(
      call(r().confirmacao.certificado, { desafio, ...assinar(desafio) }, ana),
    ).rejects.toMatchObject({ data: { falha: "expirado" } });
    const s = await call<{ confirmacao: { metodo: string } }>(
      r().confirmacao.status,
      {},
      ana,
    );
    expect(s.confirmacao.metodo).toBe("certificado");
  });

  test("every invitation carries a secret link, copied or e-mailed", async () => {
    const email = `${run}-leo@teste.dev`;
    const c = await call<{ id: string; link: string; enviado: boolean }>(
      r().convite.criar,
      { email, papel: "leitor" },
      ana,
    );
    expect(c.link).toMatch(/\/convite\/[\w-]+#t=[\w-]{32}$/);
    // Development logs the e-mail with the same link.
    expect(c.enviado).toBe(true);
    expect(avisos.mock.calls.flat().join("\n")).toContain(c.link);
    const t = new URL(c.link).hash.slice(3);
    const leo = await mod.signUp(email, "Leo");
    await expect(
      call(r().convite.ver, { id: c.id }, leo),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      mod.auth.api.acceptInvitation({
        headers: leo,
        body: { invitationId: c.id },
      }),
    ).rejects.toThrow("Abra o link do convite");
    // A new link: the old one stops working.
    const novo = await call<{ link: string }>(
      r().convite.novoLink,
      { id: c.id },
      ana,
    );
    const t2 = new URL(novo.link).hash.slice(3);
    await expect(
      call(r().convite.aceitar, { id: c.id, t }, leo),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await call(r().convite.ver, { id: c.id, t: t2 }, leo)).toMatchObject(
      { deSocio: false, papel: "leitor" },
    );
    expect(
      await call(r().convite.aceitar, { id: c.id, t: t2 }, leo),
    ).toMatchObject({ papel: "leitor", organizationId: orgId });
  });

  test("a CNPJ another account has: the certificate makes your own company", async () => {
    const caio = await mod.signUp(`${run}-caio@teste.dev`, "Caio");
    const criar = () =>
      mod.auth.api.createOrganization({
        headers: caio,
        body: { name: `${run}-c`, slug: `${run}-c`, cnpj },
      });
    await expect(criar()).rejects.toMatchObject({
      body: { code: "CNPJ_EXIGE_CERTIFICADO" },
    });
    const { desafio } = await call<{ desafio: string }>(
      r().confirmacao.desafioCadastro,
      { cnpj },
      caio,
    );
    await call(
      r().confirmacao.certificadoCadastro,
      { desafio, ...assinar(desafio) },
      caio,
    );
    const org = await criar();
    const [o] = await mod.db
      .select({ metodo: organization.confirmacaoMetodo })
      .from(organization)
      .where(mod.eq(organization.id, org?.id as string));
    expect(o?.metodo).toBe("certificado");
    // Nothing of Ana's company: Caio is a member of his own only.
    await expect(
      mod.auth.api.setActiveOrganization({
        headers: caio,
        body: { organizationId: orgId },
      }),
    ).rejects.toThrow();
    // The proof was used up: a second company needs another check.
    await expect(
      mod.auth.api.createOrganization({
        headers: caio,
        body: { name: `${run}-d`, slug: `${run}-d`, cnpj },
      }),
    ).rejects.toMatchObject({ body: { code: "CNPJ_EXIGE_CERTIFICADO" } });
  });

  test("changing the CNPJ undoes the confirmation, for good", async () => {
    await mod.auth.api.updateOrganization({
      headers: ana,
      body: { organizationId: orgId, data: { cnpj: cnpjNovo() } },
    });
    expect(await call(r().confirmacao.status, {}, ana)).toMatchObject({
      confirmacao: null,
    });
    // B confirmed, then C, then B again: still unconfirmed, new proof
    // needed (A is another account's now, see the test above).
    const b = cnpjNovo();
    await mod.auth.api.updateOrganization({
      headers: ana,
      body: { organizationId: orgId, data: { cnpj: b } },
    });
    const { confirmarEmpresa } = await import(
      "@gestor-financeiro/auth/confirmacao"
    );
    expect(await confirmarEmpresa(orgId, b, "erp", null)).toBe(true);
    // A refused change (regime left blank) keeps the confirmation.
    await expect(
      mod.auth.api.updateOrganization({
        headers: ana,
        body: {
          organizationId: orgId,
          data: { cnpj: cnpjNovo(), regimeTributario: "" },
        },
      }),
    ).rejects.toThrow("regime");
    expect(await call(r().confirmacao.status, {}, ana)).toMatchObject({
      cnpj: b,
      confirmacao: { metodo: "erp" },
    });
    for (const c of [cnpjNovo(), b])
      await mod.auth.api.updateOrganization({
        headers: ana,
        body: { organizationId: orgId, data: { cnpj: c } },
      });
    expect(await call(r().confirmacao.status, {}, ana)).toMatchObject({
      confirmacao: null,
      cnpj: b,
    });
    const [o] = await mod.db
      .select({
        c: organization.confirmadaCnpj,
        m: organization.confirmacaoMetodo,
      })
      .from(organization)
      .where(mod.eq(organization.id, orgId));
    expect(o).toEqual({ c: null, m: null });
    // A certificate signed for the CNPJ the company no longer has: no
    // success without a confirmation.
    await mod.db
      .update(organization)
      .set({ cnpj })
      .where(mod.eq(organization.id, orgId));
    const { desafio } = await call<{ desafio: string }>(
      r().confirmacao.desafio,
      {},
      ana,
    );
    await mod.db
      .update(organization)
      .set({ cnpj: cnpjNovo() })
      .where(mod.eq(organization.id, orgId));
    await expect(
      call(r().confirmacao.certificado, { desafio, ...assinar(desafio) }, ana),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await mod.db
      .update(organization)
      .set({ cnpj })
      .where(mod.eq(organization.id, orgId));
    await expect(
      call(r().integracao.chaves.criar, { nome: "ERP" }, ana),
    ).rejects.toMatchObject({ data: { confirmar: true } });
  });

  test("an unconfirmed company blocks nobody; once confirmed, it does", async () => {
    const c = cnpjNovo();
    const p = pkiDeTeste(c);
    const antes = process.env.ICP_TESTE_PEM;
    const criar = (h: Headers, slug: string, doCnpj = c) =>
      mod.auth.api.createOrganization({
        headers: h,
        body: { name: slug, slug, cnpj: doCnpj },
      });
    const metodo = async (id?: string) =>
      (
        await mod.db
          .select({ m: organization.confirmacaoMetodo })
          .from(organization)
          .where(mod.eq(organization.id, id as string))
      )[0]?.m;
    const confirmar = async (h: Headers) => {
      process.env.ICP_TESTE_PEM = p.raizPem;
      const { desafio } = await call<{ desafio: string }>(
        r().confirmacao.desafio,
        {},
        h,
      );
      await call(
        r().confirmacao.certificado,
        { desafio, ...assinar(desafio, p) },
        h,
      );
    };
    const [h1, h2, h3] = (await Promise.all(
      [1, 2, 3].map((n) => mod.signUp(`${run}-u${n}@teste.dev`)),
    )) as [Headers, Headers, Headers];
    try {
      // Both register it, unconfirmed.
      const o1 = await criar(h1, `${run}-u1`);
      const o2 = await criar(h2, `${run}-u2`);
      expect([await metodo(o1?.id), await metodo(o2?.id)]).toEqual([
        null,
        null,
      ]);
      // One confirms: a third account now needs the certificate, on
      // creating and on changing a company's CNPJ.
      await confirmar(h1);
      const exige = { body: { code: "CNPJ_EXIGE_CERTIFICADO" } };
      await expect(criar(h3, `${run}-u3`)).rejects.toMatchObject(exige);
      const o3 = await criar(h3, `${run}-u3`, cnpjNovo());
      const mudar = () =>
        mod.auth.api.updateOrganization({
          headers: h3,
          body: { organizationId: o3?.id as string, data: { cnpj: c } },
        });
      await expect(mudar()).rejects.toMatchObject(exige);
      // The other holder still confirms, with its own proof.
      await confirmar(h2);
      expect([await metodo(o1?.id), await metodo(o2?.id)]).toEqual([
        "certificado",
        "certificado",
      ]);
    } finally {
      process.env.ICP_TESTE_PEM = antes;
    }
  });

  test("a partner invitation accepted as 'não sou este sócio' declares nothing", async () => {
    // A confirmed company with a QSA, through the test helper.
    const dono = await mod.signUp(`${run}-dono@teste.dev`);
    const c2 = cnpjNovo();
    const org = await mod.criarEmpresa({
      headers: dono,
      body: { name: `${run}-q`, slug: `${run}-q`, cnpj: c2 },
    });
    const { socio } = await import("@gestor-financeiro/db/schema/socios");
    const [s] = await mod.withTenant(org?.id as string, (tx) =>
      tx
        .insert(socio)
        .values({
          organizationId: org?.id as string,
          ordem: 0,
          nome: "Rui",
          tipo: "pf",
        })
        .returning({ id: socio.id }),
    );
    await mod.auth.api.setActiveOrganization({
      headers: dono,
      body: { organizationId: org?.id as string },
    });
    const email = `${run}-rui@teste.dev`;
    const [l] = await call<{ id: string; link: string }[]>(
      r().socios.convidar,
      { convites: [{ socioId: s?.id, email, papel: "leitor" }] },
      dono,
    );
    const rui = await mod.signUp(email, "Rui");
    await call(
      r().convite.aceitar,
      { id: l?.id, t: new URL(l?.link as string).hash.slice(3), souEu: false },
      rui,
    );
    const declaradas = await call<unknown[]>(r().socios.declaracoes, {}, dono);
    expect(declaradas).toEqual([]);
    const [cs] = await mod.withTenant(org?.id as string, (tx) =>
      tx
        .select({ socioId: conviteSocio.socioId })
        .from(conviteSocio)
        .where(mod.eq(conviteSocio.invitationId, l?.id as string)),
    );
    expect(cs?.socioId).toBeNull();
  });
});
