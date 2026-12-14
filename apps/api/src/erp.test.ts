// Integration test: needs a migrated Postgres. ERP answers are fixtures.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Http } from "./modules/integracao/erp/tipos";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("conectores de ERP", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  let sync: typeof import("./modules/integracao/erp/sincronizar");
  let schema: typeof import("@gestor-financeiro/db/schema/integracao");
  let pagar: typeof import("@gestor-financeiro/db/schema/pagar");
  let cad: typeof import("@gestor-financeiro/db/schema/cadastros");
  const run = `erp${Date.now()}`;
  let admin: Headers;
  let leitor: Headers;
  let outro: Headers;
  let orgA: string;
  let orgB: string;
  const pedidos: { url: string; body?: string }[] = [];
  let statusPagar = "A VENCER";

  // Omie, as documented: contas a pagar/receber and clientes, 100 per page.
  const omie: Http = async (u, init = {}) => {
    pedidos.push({ url: u, body: init.body });
    const b = JSON.parse(init.body ?? "{}");
    const json = (j: unknown, status = 200) => ({
      status,
      texto: JSON.stringify(j),
      cookies: [],
    });
    if (b.app_secret !== "segredo-omie")
      return json({ faultstring: "ERROR: chave de acesso inválida" }, 500);
    switch (b.call) {
      case "ListarClientes":
        return json({
          pagina: 1,
          total_de_paginas: 1,
          clientes_cadastro: [
            {
              codigo_cliente_omie: 1,
              razao_social: "Moinho Dois Irmãos",
              cnpj_cpf: "11.222.333/0001-81",
              tags: [{ tag: "Fornecedor" }],
            },
            // Invalid CNPJ in the ERP: imported without it.
            { codigo_cliente_omie: 2, razao_social: "Café", cnpj_cpf: "123" },
          ],
        });
      case "ListarContasPagar":
        return json({
          pagina: 1,
          total_de_paginas: 1,
          conta_pagar_cadastro: [
            {
              codigo_lancamento_omie: 500,
              codigo_cliente_fornecedor: 1,
              data_vencimento: "20/12/2026",
              valor_documento: 300,
              numero_documento: "NF 1",
              status_titulo: statusPagar,
            },
            {
              codigo_lancamento_omie: 501,
              codigo_cliente_fornecedor: 1,
              data_vencimento: "21/12/2026",
              valor_documento: 0,
              status_titulo: "A VENCER",
            },
          ],
        });
      case "ListarContasReceber":
        return json({
          pagina: 1,
          total_de_paginas: 1,
          conta_receber_cadastro: [
            {
              codigo_lancamento_omie: 600,
              codigo_cliente_fornecedor: 2,
              data_vencimento: "22/12/2026",
              valor_documento: 150.5,
              status_titulo: "A VENCER",
            },
          ],
        });
      case "LancarRecebimento":
      case "LancarPagamento":
        return json({ codigo_status: "0", codigo_baixa: 1 });
    }
    return json({ faultstring: "?" }, 500);
  };

  const call = async <O = unknown>(fn: unknown, input: unknown, h = admin) =>
    mod.call(fn as never, input as never, {
      context: await mod.ctx(h),
    }) as Promise<O>;

  beforeAll(async () => {
    process.env.ERP_CRED_KEY = "k".repeat(48);
    mod = await loadApp(url as string);
    sync = await import("./modules/integracao/erp/sincronizar");
    schema = await import("@gestor-financeiro/db/schema/integracao");
    pagar = await import("@gestor-financeiro/db/schema/pagar");
    cad = await import("@gestor-financeiro/db/schema/cadastros");
    sync.transporte.http = omie;
    admin = await mod.signUp(`a${run}@teste.dev`);
    leitor = await mod.signUp(`l${run}@teste.dev`);
    outro = await mod.signUp(`o${run}@teste.dev`);
    const criar = async (h: Headers, slug: string) =>
      (
        await mod.auth.api.createOrganization({
          headers: h,
          body: {
            name: slug,
            slug,
            cnpj: "11222333000181",
            regimeTributario: "simples",
          },
        })
      )?.id as string;
    orgA = await criar(admin, run);
    orgB = await criar(outro, `${run}b`);
    const inv = await mod.auth.api.createInvitation({
      headers: admin,
      body: {
        email: `l${run}@teste.dev`,
        role: "financeiro",
        organizationId: orgA,
      },
    });
    await mod.auth.api.acceptInvitation({
      headers: leitor,
      body: { invitationId: inv.id },
    });
    await mod.auth.api.setActiveOrganization({
      headers: leitor,
      body: { organizationId: orgA },
    });
  });

  afterAll(() => {
    delete process.env.ERP_CRED_KEY;
  });

  const erp = () => mod.appRouter.integracao.erp;
  const conexao = async () =>
    (
      await mod.db
        .select()
        .from(schema.erpConexao)
        .where(mod.eq(schema.erpConexao.organizationId, orgA))
    )[0] as typeof schema.erpConexao.$inferSelect;
  const doErp = async () =>
    mod.withTenant(orgA, (tx) =>
      tx
        .select()
        .from(pagar.titulo)
        .where(mod.eq(pagar.titulo.organizationId, orgA)),
    );

  const usuarioAdmin = async () =>
    (await mod.auth.api.getSession({ headers: admin }))?.user.id as string;

  const credOmie = {
    erp: "omie",
    appKey: "app-key-9876",
    appSecret: "segredo-omie",
  };

  test("only admins connect; the ERP refusing the keys saves nothing", async () => {
    await expect(call(erp().conectar, credOmie, leitor)).rejects.toThrow(
      /FORBIDDEN|Forbidden/i,
    );
    await expect(
      call(erp().conectar, { ...credOmie, appSecret: "errado" }),
    ).rejects.toThrow(/App Key/);
    expect(
      (await call<{ conexoes: unknown[] }>(erp().listar, {})).conexoes,
    ).toEqual([]);
  });

  test("credentials are encrypted at rest and never listed", async () => {
    await call(erp().conectar, credOmie);
    const row = await conexao();
    expect(row.credenciais).not.toContain("segredo-omie");
    expect(row.credenciais).not.toContain("app-key");
    const { conexoes } = await call<{ conexoes: Record<string, unknown>[] }>(
      erp().listar,
      {},
    );
    expect(conexoes).toHaveLength(1);
    expect(conexoes[0]).toMatchObject({
      erp: "omie",
      status: "conectada",
      final: "9876",
      recebeBaixas: true,
    });
    expect(JSON.stringify(conexoes)).not.toMatch(/segredo|credenciais/);
    // Audit says who connected, without the secret.
    const audit = await mod.withTenant(orgA, (tx) =>
      tx.select().from(mod.auditLog).where(mod.eq(mod.auditLog.entity, "erp")),
    );
    expect(audit.map((a) => a.action)).toContain("conectar");
    expect(JSON.stringify(audit)).not.toContain("segredo-omie");
  });

  test("other companies see nothing and cannot decrypt a copied blob", async () => {
    expect(
      (await call<{ conexoes: unknown[] }>(erp().listar, {}, outro)).conexoes,
    ).toEqual([]);
    expect(
      await mod.withTenant(orgB, (tx) => tx.select().from(schema.erpConexao)),
    ).toEqual([]);
    const row = await conexao();
    expect(() => sync.decifrarCred({ ...row, organizationId: orgB })).toThrow();
    await expect(
      call(erp().sincronizar, { erp: "omie" }, outro),
    ).rejects.toThrow(/não conectado/);
  });

  test("sync imports once: a second run changes nothing", async () => {
    await sync.sincronizarConexao(await conexao());
    const r1 = await conexao();
    expect(r1.status).toBe("conectada");
    expect(r1.ultimoResumo).toBe("2 cadastros, 2 títulos");
    // The zero-value conta is reported, not fatal.
    expect(r1.ultimoErro).toMatch(/1 item não importado/);
    const t1 = await doErp();
    expect(t1.map((t) => [t.externoId, t.valor]).sort()).toEqual([
      ["omie:cp:500", 30_000],
      ["omie:cr:600", 15_050],
    ]);
    const pessoas = await mod.withTenant(orgA, (tx) =>
      tx.select().from(cad.pessoa),
    );
    expect(
      pessoas.map((p) => [p.externoId, p.documento, p.cliente, p.fornecedor]),
    ).toEqual(
      expect.arrayContaining([
        ["omie:1", "11222333000181", false, true],
        ["omie:2", null, true, false],
      ]),
    );

    await sync.sincronizarConexao(await conexao());
    const t2 = await doErp();
    expect(t2).toHaveLength(2);
    // Identical resend: nothing rewritten, so the feed does not repeat them.
    expect(t2.map((t) => t.atualizadoEm.getTime()).sort()).toEqual(
      t1.map((t) => t.atualizadoEm.getTime()).sort(),
    );
  });

  test("Konto payment goes back to the ERP once; ERP cancel cancels here", async () => {
    const conta = await call<{ id: string }>(
      mod.appRouter.tesouraria.conta.criar,
      {
        nome: "Banco",
        tipo: "corrente",
        saldoInicial: 0,
        dataSaldoInicial: "2026-01-01",
      },
    );
    const cr = (await doErp()).find((t) => t.externoId === "omie:cr:600");
    await call(mod.appRouter.receber.receber, {
      ids: [cr?.id],
      contaFinanceiraId: conta.id,
      data: "2026-12-22",
    });
    statusPagar = "CANCELADO";
    pedidos.length = 0;
    await sync.sincronizarConexao(await conexao());
    const baixas = pedidos
      .map((p) => JSON.parse(p.body ?? "{}"))
      .filter((b) => b.call === "LancarRecebimento");
    expect(baixas.map((b) => b.param[0])).toEqual([
      expect.objectContaining({
        codigo_lancamento: 600,
        codigo_baixa_integracao: `konto-${cr?.id}`,
        valor: 150.5,
        data: "22/12/2026",
      }),
    ]);
    const cp = (await doErp()).find((t) => t.externoId === "omie:cp:500");
    expect(cp?.canceladoEm).not.toBeNull();
    expect((await conexao()).ultimoResumo).toMatch(
      /1 cancelados, 1 baixas enviadas/,
    );

    pedidos.length = 0;
    await sync.sincronizarConexao(await conexao());
    expect(pedidos.some((p) => p.body?.includes("LancarRecebimento"))).toBe(
      false,
    );
  });

  test("Protheus/SAP URL must be public https (SSRF)", async () => {
    for (const u of [
      "https://127.0.0.1/rest",
      "https://10.0.0.5:8181/rest",
      "https://[::1]/rest",
      "http://erp.empresa.com.br/rest",
      "https://user:pw@erp.empresa.com.br/rest",
    ]) {
      await expect(
        call(erp().conectar, {
          erp: "totvs",
          url: u,
          usuario: "u",
          senha: "s",
        }),
      ).rejects.toThrow(/https público/);
    }
    // A public-looking name that resolves inside is refused on connect.
    const { pedir } = await import("./modules/integracao/webhooks");
    await expect(pedir("https://localhost:9/rest")).rejects.toThrow(
      /Endereço interno não permitido/,
    );
  });

  test("Bling: authorize, swap the code once, then sync", async () => {
    sync.transporte.http = async (u, init = {}) => {
      if (u.endsWith("/oauth/token")) {
        expect(init.body).toBe("grant_type=authorization_code&code=c0de");
        return {
          status: 200,
          texto: JSON.stringify({
            access_token: "at",
            refresh_token: "rt",
            expires_in: 21600,
          }),
          cookies: [],
        };
      }
      return { status: 200, texto: '{"data":[]}', cookies: [] };
    };
    const r = await call<{ autorizarUrl: string }>(erp().conectar, {
      erp: "bling",
      clientId: "cliente-bling",
      clientSecret: "segredo-bling",
    });
    const estado = new URL(r.autorizarUrl).searchParams.get("state") as string;
    const listar = async () =>
      (
        await call<{ conexoes: { erp: string; status: string }[] }>(
          erp().listar,
          {},
        )
      ).conexoes.find((c) => c.erp === "bling");
    expect((await listar())?.status).toBe("pendente");
    await expect(call(erp().sincronizar, { erp: "bling" })).rejects.toThrow(
      /Autorize/,
    );
    await expect(
      sync.concluirBling("outro", "c0de", await usuarioAdmin()),
    ).rejects.toThrow(/expirada/);
    // Someone else's browser cannot finish it.
    await expect(
      sync.concluirBling(estado, "c0de", "outro-usuario"),
    ).rejects.toThrow(/expirada/);
    expect(await sync.concluirBling(estado, "c0de", await usuarioAdmin())).toBe(
      orgA,
    );
    await expect(
      sync.concluirBling(estado, "c0de", await usuarioAdmin()),
    ).rejects.toThrow(/expirada/);
    expect((await listar())?.status).toBe("conectada");
    expect(await call(erp().testar, { erp: "bling" })).toMatchObject({
      ok: true,
    });
    sync.transporte.http = omie;
  });

  test("disconnect removes credentials and keeps imported data", async () => {
    await expect(
      call(erp().desconectar, { erp: "omie" }, leitor),
    ).rejects.toThrow(/FORBIDDEN|Forbidden/i);
    await call(erp().desconectar, { erp: "omie" });
    const { conexoes } = await call<{ conexoes: { erp: string }[] }>(
      erp().listar,
      {},
    );
    expect(conexoes.map((c) => c.erp)).toEqual(["bling"]);
    expect(await doErp()).toHaveLength(2);
  });
});
