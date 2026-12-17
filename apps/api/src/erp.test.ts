// Integration test: needs a migrated Postgres. ERP answers are fixtures.
import { and, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Http } from "./modules/integracao/erp/tipos";
import { nfeDeTeste } from "./nfe-fixture";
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
  /**
   * Until a statement matching `consulta` waits on a row lock: orders a
   * race instead of guessing with a sleep.
   */
  const esperarLock = async (consulta: string) => {
    for (let i = 0; i < 400; i++) {
      const r = await mod.db.execute(
        sql`select 1 from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database() and query ilike ${consulta}`,
      );
      if (r.rows.length) return;
      await new Promise((ok) => setTimeout(ok, 10));
    }
    throw new Error(`nada esperou o lock: ${consulta}`);
  };
  let statusPagar = "A VENCER";
  let valorPagar = 300;
  // How Omie answers the next payment: ok, refused, or lost on the way back
  // after being recorded.
  let resposta: "ok" | "recusa" | "perdida" = "ok";
  const codigos = new Set<string>();
  let cancelarRecusa = false;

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
              valor_documento: valorPagar,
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
      case "LancarPagamento": {
        const codigo = b.param[0].codigo_baixa_integracao;
        if (codigos.has(codigo))
          return json(
            { faultstring: "ERROR: Código de integração já cadastrado!" },
            500,
          );
        if (resposta === "recusa")
          return json(
            { faultstring: "ERROR: Data de pagamento inválida" },
            500,
          );
        codigos.add(codigo);
        if (resposta === "perdida") throw new Error("socket hang up");
        return json({ codigo_status: "0", codigo_baixa: codigos.size });
      }
      case "CancelarRecebimento":
      case "CancelarPagamento":
        if (cancelarRecusa)
          return json({ faultstring: "ERROR: Baixa conciliada" }, 500);
        return json({ codigo_status: "0", descricao_status: "Cancelado" });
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
        await mod.criarEmpresa({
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
    const inv = await mod.convidar({
      headers: admin,
      body: {
        email: `l${run}@teste.dev`,
        role: "financeiro",
        organizationId: orgA,
      },
    });
    await mod.aceitarConvite({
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
    contaCorrente: "4321",
  };

  test("only admins connect; the ERP refusing the keys saves nothing", async () => {
    await expect(call(erp().conectar, credOmie, leitor)).rejects.toThrow(
      /FORBIDDEN|Forbidden/i,
    );
    await expect(
      call(erp().conectar, { ...credOmie, appSecret: "errado" }),
    ).rejects.toThrow(/App Key/);
    // Omie's references disagree on a payment without the account: required.
    for (const contaCorrente of [undefined, "", "12a"])
      await expect(
        call(erp().conectar, { ...credOmie, contaCorrente }),
      ).rejects.toThrow(/conta corrente|expected string|Input validation/);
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

  test("Omie never confirms the company: it cannot tell its own NF-e", async () => {
    const { organization } = await import("@gestor-financeiro/db/schema/auth");
    const sem = { confirmacaoMetodo: null, confirmadaCnpj: null };
    const [antes] = await mod.db
      .select({
        confirmacaoMetodo: organization.confirmacaoMetodo,
        confirmadaCnpj: organization.confirmadaCnpj,
      })
      .from(organization)
      .where(mod.eq(organization.id, orgA));
    await mod.db
      .update(organization)
      .set(sem)
      .where(mod.eq(organization.id, orgA));
    await sync.sincronizarConexao(await conexao());
    const [o] = await mod.db
      .select({ metodo: organization.confirmacaoMetodo })
      .from(organization)
      .where(mod.eq(organization.id, orgA));
    expect(o?.metodo).toBeNull();
    await mod.db
      .update(organization)
      .set(antes as NonNullable<typeof antes>)
      .where(mod.eq(organization.id, orgA));
  });

  test("a sync reading too much from the ERP fails instead of filling memory", async () => {
    const enorme = JSON.stringify({ pad: "x".repeat(33 * 1024 * 1024) });
    await sync.sincronizarConexao(await conexao(), async () => ({
      status: 200,
      texto: enorme,
      cookies: [],
    }));
    expect((await conexao()).ultimoErro).toMatch(/dados demais/);
  });

  test("each item shows its origin: the ERP, or Konto when typed here", async () => {
    const pessoas = await mod.withTenant(orgA, (tx) =>
      tx.select().from(cad.pessoa),
    );
    expect(new Set(pessoas.map((p) => p.origem))).toEqual(new Set(["omie"]));
    await call(mod.appRouter.pagar.criar, {
      descricao: "Aluguel",
      valor: 10_000,
      vencimento: "2026-12-30",
    });
    const lista = await call<{ externoId: string | null; fonte: string }[]>(
      mod.appRouter.pagar.listar,
      {},
    );
    expect(lista.map((t) => [t.externoId, t.fonte]).sort()).toEqual([
      [null, "konto"],
      ["omie:cp:500", "omie"],
    ]);
  });

  test("sync writes only what the ERP sends: local fields and approval stay", async () => {
    const [centro] = await mod.withTenant(orgA, (tx) =>
      tx
        .insert(cad.centroCusto)
        .values({ organizationId: orgA, nome: `Loja ${run}` })
        .returning(),
    );
    const [plano] = await mod.withTenant(orgA, (tx) =>
      tx
        .insert(cad.conta)
        .values({ organizationId: orgA, codigo: "4.1", nome: "Insumos" })
        .returning(),
    );
    const cp = (await doErp()).find((t) => t.externoId === "omie:cp:500");
    const local = {
      contaId: plano?.id,
      centroCustoId: centro?.id,
      observacao: "conferido com o pedido",
      pessoaId: cp?.pessoaId,
      requerAprovacao: true,
      aprovadoEm: new Date(),
    };
    await mod.withTenant(orgA, (tx) =>
      tx
        .update(pagar.titulo)
        .set(local)
        .where(mod.eq(pagar.titulo.id, cp?.id as string)),
    );
    const manter = (t?: typeof pagar.titulo.$inferSelect) => ({
      contaId: t?.contaId,
      centroCustoId: t?.centroCustoId,
      observacao: t?.observacao,
      pessoaId: t?.pessoaId,
    });
    await sync.sincronizarConexao(await conexao());
    let depois = (await doErp()).find((t) => t.id === cp?.id);
    expect(manter(depois)).toEqual(manter({ ...cp, ...local } as never));
    // Nothing the ERP sends changed: the approval stands.
    expect(depois?.aprovadoEm).not.toBeNull();

    // A new amount in the ERP lands; Konto's own fields stay.
    valorPagar = 320;
    await sync.sincronizarConexao(await conexao());
    depois = (await doErp()).find((t) => t.id === cp?.id);
    expect(depois?.valor).toBe(32_000);
    expect(manter(depois)).toEqual(manter({ ...cp, ...local } as never));
    valorPagar = 300;
    await sync.sincronizarConexao(await conexao());
  });

  const conta = async () =>
    (
      await call<{ id: string }>(mod.appRouter.tesouraria.conta.criar, {
        nome: `Banco ${Math.random()}`,
        tipo: "corrente",
        saldoInicial: 0,
        dataSaldoInicial: "2026-01-01",
      })
    ).id;
  const marcas = (tituloId: string) =>
    mod.withTenant(orgA, (tx) =>
      tx
        .select()
        .from(schema.erpBaixa)
        .where(mod.eq(schema.erpBaixa.tituloId, tituloId))
        .orderBy(schema.erpBaixa.createdAt),
    );
  const enviados = (call: string) =>
    pedidos
      .map((p) => JSON.parse(p.body ?? "{}"))
      .filter((b) => b.call === call)
      .map((b) => b.param[0]);

  test("Konto payment goes back to the ERP once; ERP cancel cancels here", async () => {
    const cr = (await doErp()).find((t) => t.externoId === "omie:cr:600");
    await call(mod.appRouter.receber.receber, {
      ids: [cr?.id],
      contaFinanceiraId: await conta(),
      data: "2026-12-22",
    });
    statusPagar = "CANCELADO";
    pedidos.length = 0;
    await sync.sincronizarConexao(await conexao());
    const [m] = await marcas(cr?.id as string);
    expect(m).toMatchObject({ status: "enviada", externoId: "1" });
    expect(m?.codigo).toMatch(/^K[0-9a-f]{19}$/);
    expect(enviados("LancarRecebimento")).toEqual([
      expect.objectContaining({
        codigo_lancamento: 600,
        codigo_baixa_integracao: m?.codigo,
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
    expect(enviados("LancarRecebimento")).toEqual([]);
    statusPagar = "A VENCER";
  });

  test("reversed or edited payment is undone in the ERP before the new one", async () => {
    const cr = (await doErp()).find((t) => t.externoId === "omie:cr:600");
    const [antiga] = await marcas(cr?.id as string);
    await call(mod.appRouter.receber.estornar, { id: cr?.id });
    await call(mod.appRouter.receber.receber, {
      ids: [cr?.id],
      contaFinanceiraId: await conta(),
      data: "2026-12-23",
    });
    pedidos.length = 0;
    await sync.sincronizarConexao(await conexao());
    expect(enviados("CancelarRecebimento")).toEqual([
      { codigo_baixa_integracao: antiga?.codigo },
    ]);
    expect(enviados("LancarRecebimento")).toEqual([
      expect.objectContaining({ data: "23/12/2026" }),
    ]);
    const todas = await marcas(cr?.id as string);
    expect(todas.map((x) => [x.pagoEm, x.status])).toEqual([
      ["2026-12-22", "estornada"],
      ["2026-12-23", "enviada"],
    ]);
    // Reversed in Konto and not paid again: the ERP payment is undone. A
    // refused reversal is tried again on later syncs, with no new change.
    await call(mod.appRouter.receber.estornar, { id: cr?.id });
    cancelarRecusa = true;
    await sync.sincronizarConexao(await conexao());
    expect((await marcas(cr?.id as string)).at(-1)).toMatchObject({
      status: "enviada",
      erro: expect.stringMatching(/Baixa conciliada/),
    });
    expect((await conexao()).ultimoErro).toMatch(/estorno da baixa/);
    cancelarRecusa = false;
    pedidos.length = 0;
    await sync.sincronizarConexao(await conexao());
    expect(enviados("CancelarRecebimento")).toHaveLength(1);
    expect(enviados("LancarRecebimento")).toEqual([]);
    expect((await marcas(cr?.id as string)).at(-1)?.status).toBe("estornada");
  });

  test("refused payment is retried; one lost on the way is never doubled", async () => {
    const cr = (await doErp()).find((t) => t.externoId === "omie:cr:600");
    await call(mod.appRouter.receber.receber, {
      ids: [cr?.id],
      contaFinanceiraId: await conta(),
      data: "2026-12-24",
    });
    resposta = "recusa";
    await sync.sincronizarConexao(await conexao());
    expect((await marcas(cr?.id as string)).at(-1)).toMatchObject({
      status: "falhou",
      tentativas: 1,
    });
    expect((await conexao()).ultimoErro).toMatch(/baixa pede atenção/);

    // Next run: ERP recorded it but the answer was lost.
    resposta = "perdida";
    await sync.sincronizarConexao(await conexao());
    const perdida = (await marcas(cr?.id as string)).at(-1);
    expect(perdida).toMatchObject({ status: "enviando", tentativas: 2 });

    // Then: same code again, Omie says it already has it. Exactly once.
    resposta = "ok";
    pedidos.length = 0;
    await sync.sincronizarConexao(await conexao());
    expect(enviados("LancarRecebimento")).toEqual([
      expect.objectContaining({ codigo_baixa_integracao: perdida?.codigo }),
    ]);
    expect((await marcas(cr?.id as string)).at(-1)?.status).toBe("enviada");
    expect([...codigos].filter((c) => c === perdida?.codigo)).toHaveLength(1);
    pedidos.length = 0;
    await sync.sincronizarConexao(await conexao());
    expect(enviados("LancarRecebimento")).toEqual([]);
  });

  test("título with withholdings: not overwritten, payment goes back gross", async () => {
    const cp = (await doErp()).find((t) => t.externoId === "omie:cp:500");
    // Konto keeps the net (300 - 15 IRRF) and the guide; the ERP the gross.
    await mod.withTenant(orgA, async (tx) => {
      await tx
        .update(pagar.titulo)
        // Reopened (cancelled by the ERP in an earlier test).
        .set({ valor: 28_500, canceladoEm: null })
        .where(mod.eq(pagar.titulo.id, cp?.id as string));
      await tx.insert(pagar.retencao).values({
        organizationId: orgA,
        tituloId: cp?.id as string,
        tributo: "irrf",
        aliquota: 500,
        base: 30_000,
        valor: 1_500,
      });
    });
    valorPagar = 310;
    await sync.sincronizarConexao(await conexao());
    expect((await doErp()).find((t) => t.id === cp?.id)?.valor).toBe(28_500);
    expect((await conexao()).ultimoErro ?? "").not.toMatch(/retenç|CONFLICT/i);
    valorPagar = 300;

    await call(mod.appRouter.pagar.pagar, {
      ids: [cp?.id],
      contaFinanceiraId: await conta(),
      data: "2026-12-20",
    });
    pedidos.length = 0;
    await sync.sincronizarConexao(await conexao());
    expect(enviados("LancarPagamento")).toEqual([
      expect.objectContaining({ codigo_lancamento: 500, valor: 300 }),
    ]);
  });

  test("a reconnection during a sync wins over the sync's writes", async () => {
    const velha = await conexao();
    await call(erp().conectar, { ...credOmie, appKey: "app-key-1111" });
    const nova = await conexao();
    expect(nova.versao).toBe(velha.versao + 1);
    pedidos.length = 0;
    await sync.sincronizarConexao(velha);
    // What the stale run read is not written, and it sends no payment.
    const { desc } = await import("drizzle-orm");
    const [ultimo] = await mod.withTenant(orgA, (tx) =>
      tx
        .select()
        .from(schema.integracaoLog)
        .orderBy(desc(schema.integracaoLog.createdAt))
        .limit(1),
    );
    expect(ultimo?.erro).toMatch(/mudou durante a sincronização/);
    expect(enviados("LancarPagamento")).toEqual([]);
    const depois = await conexao();
    expect(depois.final).toBe("1111");
    expect(depois.credenciais).toBe(nova.credenciais);
    // The stale run neither reschedules nor reports over the new connection.
    expect(depois.proximaEm.getTime()).toBe(nova.proximaEm.getTime());
    expect(depois.ultimaSincronizacao).toEqual(nova.ultimaSincronizacao);
    expect(depois.emExecucao).toBeNull();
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
    // While the ERP answers, the test holds the lease (committed: the
    // scheduler sees it) and no tenant transaction stays open.
    const http = sync.transporte.http;
    const durante: { presas: number; lease: unknown }[] = [];
    sync.transporte.http = async (u, init) => {
      const presas = await mod.db.execute(
        sql`select 1 from pg_stat_activity where datname = current_database() and state = 'idle in transaction' and query ilike '%from "erp_conexao" where "erp_conexao"."erp"%'`,
      );
      const [l] = await mod.db
        .select({ emExecucao: schema.erpConexao.emExecucao })
        .from(schema.erpConexao)
        .where(
          and(
            mod.eq(schema.erpConexao.organizationId, orgA),
            mod.eq(schema.erpConexao.erp, "bling"),
          ),
        );
      durante.push({ presas: presas.rows.length, lease: l?.emExecucao });
      return http(u, init);
    };
    expect(await call(erp().testar, { erp: "bling" })).toMatchObject({
      ok: true,
    });
    sync.transporte.http = http;
    expect(durante).toEqual([{ presas: 0, lease: expect.any(Date) }]);
    // While a sync holds the connection the test waits its turn: both would
    // spend the same refresh token. It never touches the sync's lease.
    const linha = (
      await mod.db
        .select()
        .from(schema.erpConexao)
        .where(mod.eq(schema.erpConexao.organizationId, orgA))
    ).find((r) => r.erp === "bling") as typeof schema.erpConexao.$inferSelect;
    expect(linha.emExecucao).toBeNull();
    const rodando = new Date();
    await mod.db
      .update(schema.erpConexao)
      .set({ emExecucao: rodando })
      .where(mod.eq(schema.erpConexao.id, linha.id));
    const antesTeste = pedidos.length;
    expect(await call(erp().testar, { erp: "bling" })).toMatchObject({
      ok: false,
      mensagem: expect.stringMatching(/sincronização está em andamento/),
    });
    expect(pedidos.length).toBe(antesTeste);
    const [depois] = await mod.db
      .select({ emExecucao: schema.erpConexao.emExecucao })
      .from(schema.erpConexao)
      .where(mod.eq(schema.erpConexao.id, linha.id));
    expect(depois?.emExecucao).toEqual(rodando);
    await mod.db
      .update(schema.erpConexao)
      .set({ emExecucao: null })
      .where(mod.eq(schema.erpConexao.id, linha.id));

    // The authorization link lasts ~10 minutes.
    const nova = async () =>
      new URL(
        (await call<{ autorizarUrl: string }>(erp().autorizarBling, {}))
          .autorizarUrl,
      ).searchParams.get("state") as string;
    const vencida = await nova();
    await mod.db
      .update(schema.erpConexao)
      .set({ oauthExpiraEm: new Date(Date.now() - 1000) })
      .where(
        and(
          mod.eq(schema.erpConexao.organizationId, orgA),
          mod.eq(schema.erpConexao.erp, "bling"),
        ),
      );
    await expect(
      sync.concluirBling(vencida, "c0de", await usuarioAdmin()),
    ).rejects.toThrow(/expirada/);
    // Started as admin, no longer admin when coming back: refused.
    const estadoLeitor = await nova();
    const idLeitor = (await mod.auth.api.getSession({ headers: leitor }))?.user
      .id as string;
    await mod.db
      .update(schema.erpConexao)
      .set({ criadoPor: idLeitor })
      .where(
        and(
          mod.eq(schema.erpConexao.organizationId, orgA),
          mod.eq(schema.erpConexao.erp, "bling"),
        ),
      );
    await expect(
      sync.concluirBling(estadoLeitor, "c0de", idLeitor),
    ).rejects.toThrow(/administradores/);
    sync.transporte.http = omie;
  });

  test("Bling: a callback overtaken by a newer link writes nothing", async () => {
    const bling = async () =>
      (
        await mod.db
          .select()
          .from(schema.erpConexao)
          .where(mod.eq(schema.erpConexao.organizationId, orgA))
      ).find((r) => r.erp === "bling") as typeof schema.erpConexao.$inferSelect;
    const novoLink = async () =>
      new URL(
        (await call<{ autorizarUrl: string }>(erp().autorizarBling, {}))
          .autorizarUrl,
      ).searchParams.get("state") as string;
    const autorizacoes = async () =>
      (
        await mod.db
          .select()
          .from(mod.auditLog)
          .where(mod.eq(mod.auditLog.entityId, (await bling()).id))
      ).filter((a) => a.action === "autorizar").length;
    await mod.db
      .update(schema.erpConexao)
      .set({ criadoPor: await usuarioAdmin(), ultimoErro: null })
      .where(
        and(
          mod.eq(schema.erpConexao.organizationId, orgA),
          mod.eq(schema.erpConexao.erp, "bling"),
        ),
      );

    // While A swaps its code the admin asks for a new link (B).
    const a = await novoLink();
    let falhar = false;
    sync.transporte.http = async () => {
      await novoLink();
      if (falhar) return { status: 400, texto: "{}", cookies: [] };
      return {
        status: 200,
        texto: JSON.stringify({
          access_token: "velho",
          refresh_token: "velho",
          expires_in: 21600,
        }),
        cookies: [],
      };
    };
    const antes = await bling();
    const audit = await autorizacoes();
    await expect(
      sync.concluirBling(a, "c0de", await usuarioAdmin()),
    ).rejects.toThrow(/substituída/);
    const depois = await bling();
    expect(depois.credenciais).toBe(antes.credenciais);
    expect(await autorizacoes()).toBe(audit);

    // A failed swap of an overtaken link does not stamp its error either.
    falhar = true;
    await expect(
      sync.concluirBling(await novoLink(), "c0de", await usuarioAdmin()),
    ).rejects.toThrow();
    expect((await bling()).ultimoErro).toBeNull();
    // A new link while a sync refreshes the tokens: they are still saved
    // (the old refresh token stops working once Bling rotates it).
    const lido = await bling();
    await novoLink();
    let recusou = false;
    sync.transporte.http = async (u) => {
      if (u.endsWith("/oauth/token"))
        return {
          status: 200,
          texto: JSON.stringify({
            access_token: "renovado",
            refresh_token: "renovado",
            expires_in: 21600,
          }),
          cookies: [],
        };
      if (!recusou) {
        recusou = true;
        return { status: 401, texto: "{}", cookies: [] };
      }
      return { status: 200, texto: '{"data":[]}', cookies: [] };
    };
    await sync.adaptadorDe(lido).testar();
    expect(sync.decifrarCred(await bling())).toMatchObject({
      refreshToken: "renovado",
    });

    sync.transporte.http = omie;
  });

  test("Bling: a revoked authorization waits for a new one, no retries", async () => {
    const bling = async () =>
      (
        await mod.db
          .select()
          .from(schema.erpConexao)
          .where(mod.eq(schema.erpConexao.organizationId, orgA))
      ).find((r) => r.erp === "bling") as typeof schema.erpConexao.$inferSelect;
    const marcas = async () =>
      (
        await mod.db
          .select()
          .from(schema.erpBaixa)
          .where(mod.eq(schema.erpBaixa.organizationId, orgA))
      ).length;
    // Bling's answers once the app's scopes change: every token is revoked.
    sync.transporte.http = async (u) =>
      u.endsWith("/oauth/token")
        ? {
            status: 400,
            texto:
              '{"error":{"type":"invalid_grant","message":"invalid_grant","description":"Invalid refresh token"}}',
            cookies: [],
          }
        : {
            status: 401,
            texto:
              '{"error":{"type":"invalid_token","message":"invalid_token"}}',
            cookies: [],
          };
    const antes = await marcas();
    await sync.sincronizarConexao(await bling());
    const row = await bling();
    expect(row.status).toBe("pendente");
    expect(row.ultimoErro).toMatch(/revogou a autorização.*Autorizar de novo/);
    expect(row.ultimoErro).not.toMatch(/Client Secret|Error|at /);
    expect(row.emExecucao).toBeNull();
    expect(await marcas()).toBe(antes);
    // Due again, yet the scheduler leaves it alone until it is authorized.
    const vencida = new Date(Date.now() - 1000);
    await mod.db
      .update(schema.erpConexao)
      .set({ proximaEm: vencida })
      .where(mod.eq(schema.erpConexao.id, row.id));
    // Scoped to this company: other tenants' due connections in the shared
    // test database must not run against this test's fake Bling.
    // Its other connections are kept out so only the Bling row is in play.
    const outras = (
      await mod.db
        .select()
        .from(schema.erpConexao)
        .where(mod.eq(schema.erpConexao.organizationId, orgA))
    ).filter((r) => r.id !== row.id);
    for (const o of outras)
      await mod.db
        .update(schema.erpConexao)
        .set({ proximaEm: new Date(Date.now() + 3_600_000) })
        .where(mod.eq(schema.erpConexao.id, o.id));
    expect(await sync.sincronizarErps(sync.transporte.http, orgA)).toBe(0);
    for (const o of outras)
      await mod.db
        .update(schema.erpConexao)
        .set({ proximaEm: o.proximaEm })
        .where(mod.eq(schema.erpConexao.id, o.id));
    expect((await bling()).proximaEm.getTime()).toBe(vencida.getTime());
    expect((await bling()).emExecucao).toBeNull();
    await mod.db
      .update(schema.erpConexao)
      .set({ status: "conectada", ultimoErro: null })
      .where(mod.eq(schema.erpConexao.id, row.id));
    sync.transporte.http = omie;
  });

  test("Bling: a NF-e it sent confirms the company; imported or failing, the sync goes on", async () => {
    const { organization } = await import("@gestor-financeiro/db/schema/auth");
    const bling = async () =>
      (
        await mod.db
          .select()
          .from(schema.erpConexao)
          .where(mod.eq(schema.erpConexao.organizationId, orgA))
      ).find((r) => r.erp === "bling") as typeof schema.erpConexao.$inferSelect;
    const metodo = async () =>
      (
        await mod.db
          .select({ m: organization.confirmacaoMetodo })
          .from(organization)
          .where(mod.eq(organization.id, orgA))
      )[0]?.m;
    await mod.db
      .update(organization)
      .set({ confirmacaoMetodo: null, confirmadaCnpj: null })
      .where(mod.eq(organization.id, orgA));
    const nota = nfeDeTeste("11222333000181");
    const http =
      (situacao: number, status = 200): Http =>
      async (u) => {
        const n = { id: 1, tipo: 1, situacao, chaveAcesso: nota.chave };
        const json = (j: unknown, s = 200) => ({
          status: s,
          texto: JSON.stringify(j),
          cookies: [],
        });
        if (u.includes("situacao=5") && status !== 200) return json({}, status);
        if (u.includes("/nfe?")) return json({ data: [n] });
        if (u.endsWith("/nfe/1"))
          return json({ data: { ...n, xml: nota.xml } });
        return json({ data: [] });
      };
    const status = async () =>
      (await call<{ erp: string }>(mod.appRouter.confirmacao.status, {})).erp;
    // An imported note, then a broken answer: not confirmed, sync fine.
    for (const h of [http(7), http(5, 500)]) {
      await sync.sincronizarConexao(await bling(), h);
      expect(await metodo()).toBeNull();
      expect((await bling()).status).toBe("conectada");
      expect(await status()).toBe("conectado");
    }
    // No scope for NF-e: said, with what to do.
    await sync.sincronizarConexao(await bling(), http(5, 403));
    expect(await metodo()).toBeNull();
    expect((await bling()).status).toBe("conectada");
    expect((await bling()).ultimoErro).toMatch(/escopo "Notas Fiscais"/);
    await sync.sincronizarConexao(await bling(), http(5));
    expect(await metodo()).toBe("erp");
    // The connector waits 350 ms between calls (Bling's 3 per second).
  }, 30_000);

  test("a run whose log cannot be written still frees the connection", async () => {
    const { sql } = await import("drizzle-orm");
    const omieRow = async () =>
      (
        await mod.db
          .select()
          .from(schema.erpConexao)
          .where(mod.eq(schema.erpConexao.organizationId, orgA))
      ).find((r) => r.erp === "omie") as typeof schema.erpConexao.$inferSelect;
    // Every log line of this company fails (only this company: other
    // test files write logs at the same time).
    await mod.db.execute(
      sql.raw(`create or replace function erp_teste_log() returns trigger
        language plpgsql as $$ begin raise exception 'log fora do ar'; end $$;
        create trigger erp_teste_log before insert on integracao_log
        for each row when (new.organization_id = '${orgA}')
        execute function erp_teste_log();`),
    );
    try {
      await mod.db
        .update(schema.erpConexao)
        .set({ emExecucao: new Date() })
        .where(mod.eq(schema.erpConexao.id, (await omieRow()).id));
      await sync.sincronizarConexao(await omieRow());
      expect((await omieRow()).emExecucao).toBeNull();
    } finally {
      await mod.db.execute(
        sql.raw(`drop trigger erp_teste_log on integracao_log;
          drop function erp_teste_log();`),
      );
    }
  });

  test("an old run never frees the lease a newer run holds", async () => {
    const omieRow = async () =>
      (
        await mod.db
          .select()
          .from(schema.erpConexao)
          .where(mod.eq(schema.erpConexao.organizationId, orgA))
      ).find((r) => r.erp === "omie") as typeof schema.erpConexao.$inferSelect;
    const id = (await omieRow()).id;
    // A run whose lease expired (over 2 h), claimed again by a new run.
    const velho = new Date(Date.now() - 3 * 3_600_000);
    const novo = new Date();
    await mod.db
      .update(schema.erpConexao)
      .set({ emExecucao: novo })
      .where(mod.eq(schema.erpConexao.id, id));
    const antes = await omieRow();
    const http = sync.transporte.http;
    let chamadas = 0;
    sync.transporte.http = async (u, init) => {
      chamadas++;
      return http(u, init);
    };
    await sync.sincronizarConexao({ ...antes, emExecucao: velho });
    sync.transporte.http = http;
    expect(chamadas).toBeGreaterThan(0);
    // Same versao, but not its lease: nothing of the old run lands.
    expect(await omieRow()).toEqual(antes);
    // Its own lease, it frees.
    await sync.sincronizarConexao(await omieRow());
    expect((await omieRow()).emExecucao).toBeNull();
  });

  test("a Bling placeholder never replaces the description read under the lock", async () => {
    const { planoDaEmpresa } = await import(
      "@gestor-financeiro/auth/plano-empresa"
    );
    const { gravarTitulo } = await import("./modules/integracao/api");
    const plano = await planoDaEmpresa(orgA);
    const placeholder = {
      natureza: "pagar" as const,
      descricao: "Conta a pagar Bling 990",
      valor: 1_000,
      vencimento: "2026-12-30",
      externoId: "bling:cp:990",
    };
    const escrever = () =>
      mod.withTenant(orgA, (tx) =>
        gravarTitulo(
          { tx, organizationId: orgA, plano },
          placeholder,
          { erp: "bling" },
          {
            parcial: true,
            importado: { erp: "bling", conta: "B" },
            descricaoProvisoria: true,
          },
        ),
      );
    // New: named by the placeholder.
    const { id } = (await escrever()) as { id: string };
    // Edited and approved in Konto after the sync read it, before it wrote.
    const aprovadoEm = new Date();
    await mod.db
      .update(pagar.titulo)
      .set({ descricao: "Farinha de trigo", aprovadoEm })
      .where(mod.eq(pagar.titulo.id, id));
    await escrever();
    const [t] = await mod.db
      .select()
      .from(pagar.titulo)
      .where(mod.eq(pagar.titulo.id, id));
    expect(t).toMatchObject({ descricao: "Farinha de trigo", aprovadoEm });
  });

  test("Protheus: a client listed after its supplier keeps the saved cadastro", async () => {
    const { planoDaEmpresa } = await import(
      "@gestor-financeiro/auth/plano-empresa"
    );
    const plano = await planoDaEmpresa(orgA);
    const doc = "45.723.174/0001-10";
    const gravar = (dados: Parameters<typeof sync.gravar>[2]) =>
      mod.withTenant(orgA, (tx) =>
        sync.gravar({ tx, organizationId: orgA, plano }, "totvs", dados, "T"),
      );
    // First sync: only the supplier exists.
    await gravar({
      pessoas: [
        {
          externoId: "totvs:sa2-F01",
          nome: "Moinho Sul",
          documento: doc,
          cliente: false,
          fornecedor: true,
        },
      ],
      titulos: [],
    });
    // Then the same CNPJ appears as a client, listed first (SA1 before SA2).
    const r = await gravar({
      pessoas: [
        {
          externoId: "totvs:sa1-C01",
          nome: "Moinho Sul",
          documento: doc,
          cliente: true,
          fornecedor: false,
        },
        {
          externoId: "totvs:sa2-F01",
          nome: "Moinho Sul",
          documento: doc,
          cliente: false,
          fornecedor: true,
        },
      ],
      titulos: [
        {
          externoId: "totvs:se1-01-NF1-1",
          natureza: "receber",
          descricao: "NF 1",
          valor: 50_000,
          vencimento: "2026-12-30",
          pessoa: "totvs:sa1-C01",
          situacao: "aberto",
        },
      ],
    });
    expect(r.falhas).toEqual([]);
    const [p] = await mod.withTenant(orgA, (tx) =>
      tx
        .select()
        .from(cad.pessoa)
        .where(mod.eq(cad.pessoa.externoId, "totvs:sa2-F01")),
    );
    expect(p).toMatchObject({ cliente: true, fornecedor: true });
    const t = (await doErp()).find((x) => x.externoId === "totvs:se1-01-NF1-1");
    expect(t?.pessoaId).toBe(p?.id);

    // The saved supplier comes back with a blank name: the client's name
    // fills it, and a new título still links to the saved cadastro.
    const r2 = await gravar({
      pessoas: [
        {
          externoId: "totvs:sa1-C01",
          nome: "Moinho Sul",
          documento: doc,
          cliente: true,
          fornecedor: false,
        },
        {
          externoId: "totvs:sa2-F01",
          nome: " ",
          documento: doc,
          cliente: false,
          fornecedor: true,
        },
      ],
      titulos: [
        {
          externoId: "totvs:se1-01-NF2-1",
          natureza: "receber",
          descricao: "NF 2",
          valor: 20_000,
          vencimento: "2026-12-30",
          pessoa: "totvs:sa1-C01",
          situacao: "aberto",
        },
      ],
    });
    expect(r2.falhas).toEqual([]);
    const t2 = (await doErp()).find(
      (x) => x.externoId === "totvs:se1-01-NF2-1",
    );
    expect(t2?.pessoaId).toBe(p?.id);
  });

  test("an ERP cancel rechecks the título under its lock", async () => {
    const { planoDaEmpresa } = await import(
      "@gestor-financeiro/auth/plano-empresa"
    );
    const plano = await planoDaEmpresa(orgA);
    const t = (await doErp()).find(
      (x) => x.externoId === "totvs:se1-01-NF1-1",
    ) as { id: string; canceladoEm: Date | null };
    expect(t.canceladoEm).toBeNull();
    // Konto adds a withholding while the ERP cancel is on its way.
    let soltar = () => {};
    const segura = new Promise<void>((r) => {
      soltar = r;
    });
    let travou = () => {};
    const travado = new Promise<void>((r) => {
      travou = r;
    });
    const edicao = mod.db.transaction(async (tx) => {
      await tx
        .select()
        .from(pagar.titulo)
        .where(mod.eq(pagar.titulo.id, t.id))
        .for("update");
      await tx.insert(pagar.retencao).values({
        organizationId: orgA,
        tituloId: t.id,
        tributo: "irrf",
        aliquota: 150,
        base: 50_000,
        valor: 750,
      });
      travou();
      await segura;
    });
    // The cancel's first read sees no withholding (not committed yet); it
    // must then wait on the título's lock and reread.
    await travado;
    const cancelamento = mod.withTenant(orgA, (tx) =>
      sync.gravar(
        { tx, organizationId: orgA, plano },
        "totvs",
        {
          pessoas: [],
          titulos: [
            {
              externoId: "totvs:se1-01-NF1-1",
              natureza: "receber",
              descricao: "NF 1",
              valor: 50_000,
              vencimento: "2026-12-30",
              situacao: "cancelado",
            },
          ],
        },
        "T",
      ),
    );
    await esperarLock('%"titulo"%for update%');
    soltar();
    await edicao;
    expect((await cancelamento).cancelados).toBe(0);
    expect((await doErp()).find((x) => x.id === t.id)?.canceladoEm).toBeNull();
  });

  test("another account of the same ERP never writes over a título", async () => {
    const { planoDaEmpresa } = await import(
      "@gestor-financeiro/auth/plano-empresa"
    );
    const plano = await planoDaEmpresa(orgA);
    const nota = (valor: number, situacao: "aberto" | "cancelado") => ({
      pessoas: [],
      titulos: [
        {
          externoId: "sap:inv:500",
          natureza: "receber" as const,
          descricao: "Nota 500",
          valor,
          vencimento: "2026-12-30",
          situacao,
        },
      ],
    });
    const gravar = (dados: ReturnType<typeof nota>, conta: string) =>
      mod.withTenant(orgA, (tx) =>
        sync.gravar({ tx, organizationId: orgA, plano }, "sap", dados, conta),
      );
    await gravar(nota(10_000, "aberto"), "SBO_A");
    // Reconnected to another CompanyDB: DocEntry 500 is another invoice.
    const r = await gravar(nota(99_000, "aberto"), "SBO_B");
    expect(r.falhas.join()).toMatch(/outra conta do ERP/);
    await gravar(nota(99_000, "cancelado"), "SBO_B");
    const t = (await doErp()).find((x) => x.externoId === "sap:inv:500");
    expect(t).toMatchObject({
      valor: 10_000,
      canceladoEm: null,
      erpOrigem: "sap",
      erpConta: "SBO_A",
    });
  });

  test("ERP category and cost centre fill a título once; NF-e XML lands in fiscal", async () => {
    const { planoDaEmpresa } = await import(
      "@gestor-financeiro/auth/plano-empresa"
    );
    const { dvMod11 } = await import("@gestor-financeiro/auth/sped");
    const fiscal = await import("@gestor-financeiro/db/schema/fiscal");
    const p = await planoDaEmpresa(orgA);
    const plano = { ...p, recursos: [...p.recursos, "fiscal" as const] };
    await call(mod.appRouter.cadastros.conta.criar, {
      codigo: "8",
      nome: "Despesas ERP",
    });
    await call(mod.appRouter.cadastros.conta.criar, {
      codigo: "8.1",
      nome: "Água e Luz",
    });
    await call(mod.appRouter.cadastros.conta.criar, {
      codigo: "8.2",
      nome: "Frete",
    });
    await call(mod.appRouter.cadastros.conta.criar, {
      codigo: "8.3",
      nome: "frete",
    }).catch(() => {});
    const base = `352611${"11222333000181"}55001${"000000042"}1${"00000042"}`;
    const chave = base + dvMod11(base);
    const xml = `<nfeProc><NFe><infNFe Id="NFe${chave}"><ide><mod>55</mod><serie>1</serie><nNF>42</nNF><dhEmi>2026-11-10T10:00:00-03:00</dhEmi><tpNF>1</tpNF></ide>
<emit><CNPJ>11222333000181</CNPJ><xNome>Nós</xNome></emit><dest><CNPJ>00000000000191</CNPJ><xNome>Cliente</xNome></dest>
<det nItem="1"><prod><xProd>Item</xProd><NCM>11010010</NCM><CFOP>5102</CFOP><qCom>1.0000</qCom><vProd>10.00</vProd></prod><imposto><ICMS><ICMS00><CST>00</CST><vBC>10.00</vBC><vICMS>1.80</vICMS></ICMS00></ICMS></imposto></det>
<total><ICMSTot><vBC>10.00</vBC><vICMS>1.80</vICMS><vProd>10.00</vProd><vNF>10.00</vNF></ICMSTot></total></infNFe></NFe>
<protNFe><infProt><cStat>100</cStat></infProt></protNFe></nfeProc>`;
    const titulo = (categoria: string, centroCusto: string) => ({
      externoId: "bling:cp:9001",
      natureza: "pagar" as const,
      descricao: "Conta de luz",
      valor: 12_000,
      vencimento: "2026-12-28",
      situacao: "aberto" as const,
      categoria,
      centroCusto,
    });
    const gravar = (t: ReturnType<typeof titulo>, notas: string[] = []) =>
      mod.withTenant(orgA, (tx) =>
        sync.gravar(
          { tx, organizationId: orgA, plano },
          "bling",
          { pessoas: [], titulos: [t], notas },
          "B1",
        ),
      );
    const r = await gravar(titulo("agua  e LUZ", "Loja Centro"), [xml, xml]);
    expect(r).toMatchObject({ titulos: 1, notas: 1, falhas: [] });
    const ler = async () => {
      const [t] = await mod.withTenant(orgA, (tx) =>
        tx
          .select({
            conta: cad.conta.codigo,
            centro: cad.centroCusto.nome,
            id: pagar.titulo.id,
          })
          .from(pagar.titulo)
          .leftJoin(cad.conta, mod.eq(cad.conta.id, pagar.titulo.contaId))
          .leftJoin(
            cad.centroCusto,
            mod.eq(cad.centroCusto.id, pagar.titulo.centroCustoId),
          )
          .where(mod.eq(pagar.titulo.externoId, "bling:cp:9001")),
      );
      return t;
    };
    expect(await ler()).toMatchObject({ conta: "8.1", centro: "Loja Centro" });
    // Changed in Konto: the ERP's category no longer overwrites it.
    const t = await ler();
    await mod.withTenant(orgA, async (tx) => {
      const [k] = await tx
        .select()
        .from(cad.conta)
        .where(mod.eq(cad.conta.codigo, "8.2"));
      await tx
        .update(pagar.titulo)
        .set({ contaId: k?.id })
        .where(mod.eq(pagar.titulo.id, t?.id as string));
    });
    // Ambiguous ("Frete" and "frete") or unknown: reported, never guessed.
    const r2 = await gravar(titulo("Frete", "Loja Centro"));
    expect(r2.falhas.join()).toMatch(/categoria do ERP sem conta.*Frete/);
    expect(await ler()).toMatchObject({ conta: "8.2", centro: "Loja Centro" });
    const [doc] = await mod.withTenant(orgA, (tx) =>
      tx
        .select()
        .from(fiscal.documentoFiscal)
        .where(mod.eq(fiscal.documentoFiscal.chave, chave)),
    );
    expect(doc).toMatchObject({ origem: "bling", lado: "saida", userId: null });
    // Cancelled in the ERP: only another ERP's note is left alone.
    const outro = await mod.withTenant(orgA, (tx) =>
      sync.gravar(
        { tx, organizationId: orgA, plano },
        "omie",
        { pessoas: [], titulos: [], canceladas: [chave] },
        "O1",
      ),
    );
    expect(outro.notas).toBe(0);
    const cancelou = await mod.withTenant(orgA, (tx) =>
      sync.gravar(
        { tx, organizationId: orgA, plano },
        "bling",
        { pessoas: [], titulos: [], canceladas: [chave] },
        "B1",
      ),
    );
    expect(cancelou.notas).toBe(1);
    // Without the add-on the XML is ignored.
    const r3 = await mod.withTenant(orgA, (tx) =>
      sync.gravar(
        { tx, organizationId: orgA, plano: p },
        "bling",
        { pessoas: [], titulos: [], notas: [xml] },
        "B1",
      ),
    );
    expect(r3.notas).toBe(0);
    // Another company's note: counted, never a failure.
    const r4 = await mod.withTenant(orgA, (tx) =>
      sync.gravar(
        { tx, organizationId: orgA, plano },
        "bling",
        {
          pessoas: [],
          titulos: [],
          notas: [
            xml.replace(
              "<CNPJ>11222333000181</CNPJ>",
              "<CNPJ>00000000000272</CNPJ>",
            ),
          ],
        },
        "B1",
      ),
    );
    expect(r4).toMatchObject({ notas: 0, outroCnpj: 1, falhas: [] });
    // A título that is not written creates no cost centre.
    await gravar({
      ...titulo("Frete", "Centro Fantasma"),
      externoId: "bling:cp:9002",
      situacao: "pago",
    } as never);
    const fantasma = await mod.withTenant(orgA, (tx) =>
      tx
        .select()
        .from(cad.centroCusto)
        .where(mod.eq(cad.centroCusto.nome, "Centro Fantasma")),
    );
    expect(fantasma).toHaveLength(0);
  });

  test("filling category or the real history keeps an approval; a new amount voids it", async () => {
    const { planoDaEmpresa } = await import(
      "@gestor-financeiro/auth/plano-empresa"
    );
    const plano = await planoDaEmpresa(orgA);
    await call(mod.appRouter.cadastros.conta.criar, {
      codigo: "9",
      nome: "Aprovação ERP",
    });
    await call(mod.appRouter.cadastros.conta.criar, {
      codigo: "9.1",
      nome: "Gás de cozinha",
    });
    const gravar = (t: Record<string, unknown>) =>
      mod.withTenant(orgA, (tx) =>
        sync.gravar(
          { tx, organizationId: orgA, plano },
          "bling",
          {
            pessoas: [],
            titulos: [
              {
                externoId: "bling:cp:9100",
                natureza: "pagar",
                descricao: "Conta a pagar Bling 9100",
                descricaoProvisoria: true,
                valor: 8_000,
                vencimento: "2026-12-29",
                situacao: "aberto",
                ...t,
              } as never,
            ],
          },
          "B1",
        ),
      );
    const ler = async () =>
      (
        await mod.withTenant(orgA, (tx) =>
          tx
            .select()
            .from(pagar.titulo)
            .where(mod.eq(pagar.titulo.externoId, "bling:cp:9100")),
        )
      )[0];
    await gravar({});
    const aprovadoEm = new Date();
    await mod.withTenant(orgA, (tx) =>
      tx
        .update(pagar.titulo)
        .set({ aprovadoEm })
        .where(mod.eq(pagar.titulo.externoId, "bling:cp:9100")),
    );
    await gravar({
      descricao: "Gás da cozinha",
      descricaoProvisoria: false,
      categoria: "gas de cozinha",
    });
    const t = await ler();
    expect(t?.descricao).toBe("Gás da cozinha");
    expect(t?.contaId).not.toBeNull();
    expect(t?.aprovadoEm).toEqual(aprovadoEm);
    await gravar({ valor: 9_000 });
    expect((await ler())?.aprovadoEm).toBeNull();
  });

  test("a number where the ERP should send text does not stop the sync", async () => {
    const { planoDaEmpresa } = await import(
      "@gestor-financeiro/auth/plano-empresa"
    );
    const plano = await planoDaEmpresa(orgA);
    const r = await mod.withTenant(orgA, (tx) =>
      sync.gravar(
        { tx, organizationId: orgA, plano },
        "sap",
        {
          pessoas: [
            {
              externoId: "sap:bp:777",
              nome: 777 as never,
              telefone: 11999990000 as never,
              cliente: true,
              fornecedor: false,
            },
          ],
          titulos: [
            {
              externoId: "sap:pch:777",
              natureza: "pagar",
              descricao: "Nota de compra 123",
              valor: 1_000,
              vencimento: "2026-12-30",
              documento: 123 as never,
              situacao: "aberto",
            },
          ],
        },
        "S",
      ),
    );
    expect(r).toMatchObject({ pessoas: 1, titulos: 1, falhas: [] });
    expect(
      (await doErp()).find((x) => x.externoId === "sap:pch:777")?.documento,
    ).toBe("123");
  });

  test("no manual sync is queued on a server without ERP_CRED_KEY", async () => {
    const antes = (await conexao()).proximaEm;
    const chave = process.env.ERP_CRED_KEY;
    delete process.env.ERP_CRED_KEY;
    try {
      await expect(call(erp().sincronizar, { erp: "omie" })).rejects.toThrow(
        /ERP_CRED_KEY/,
      );
    } finally {
      process.env.ERP_CRED_KEY = chave;
    }
    expect((await conexao()).proximaEm).toEqual(antes);
  });

  test("a manual sync is refused while a run holds the connection", async () => {
    const omieAgora = async () =>
      (
        await mod.db
          .select()
          .from(schema.erpConexao)
          .where(mod.eq(schema.erpConexao.organizationId, orgA))
      ).find((r) => r.erp === "omie") as typeof schema.erpConexao.$inferSelect;
    const c = await omieAgora();
    await mod.db
      .update(schema.erpConexao)
      .set({ emExecucao: new Date() })
      .where(mod.eq(schema.erpConexao.id, c.id));
    await expect(call(erp().sincronizar, { erp: "omie" })).rejects.toThrow(
      /em andamento/,
    );
    expect((await omieAgora()).proximaEm).toEqual(c.proximaEm);
    // The run ends needing a new authorization just as the request comes
    // in: refused with that reason, not acknowledged and then dropped.
    await mod.db
      .update(schema.erpConexao)
      .set({ emExecucao: null })
      .where(mod.eq(schema.erpConexao.id, c.id));
    let pedido: Promise<unknown> | undefined;
    await mod.db.transaction(async (tx) => {
      await tx
        .select()
        .from(schema.erpConexao)
        .where(mod.eq(schema.erpConexao.id, c.id))
        .for("update");
      pedido = call(erp().sincronizar, { erp: "omie" }).catch((e) => e);
      await esperarLock('%update "erp_conexao"%');
      await tx
        .update(schema.erpConexao)
        .set({ status: "pendente" })
        .where(mod.eq(schema.erpConexao.id, c.id));
    });
    expect(String(await pedido)).toMatch(/Autorize o Konto/);
    expect((await omieAgora()).proximaEm).toEqual(c.proximaEm);
    await mod.db
      .update(schema.erpConexao)
      .set({ status: "conectada", emExecucao: new Date() })
      .where(mod.eq(schema.erpConexao.id, c.id));
    // A lease left by a crashed run (over 2 h) does not block it.
    await mod.db
      .update(schema.erpConexao)
      .set({ emExecucao: new Date(Date.now() - 3 * 3_600_000) })
      .where(mod.eq(schema.erpConexao.id, c.id));
    await call(erp().sincronizar, { erp: "omie" });
    expect((await omieAgora()).proximaEm.getTime()).toBeLessThanOrEqual(
      Date.now(),
    );
    await mod.db
      .update(schema.erpConexao)
      .set({ emExecucao: null })
      .where(mod.eq(schema.erpConexao.id, c.id));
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
    // The two imported títulos stay (plus the IRRF guide paid earlier).
    expect(
      (await doErp()).filter((t) => t.externoId?.startsWith("omie:")),
    ).toHaveLength(2);
  });

  test("beta SAP: imports only until an admin turns payments on, audited", async () => {
    const posts: string[] = [];
    const json = (b: unknown, status = 200) => ({
      status,
      texto: JSON.stringify(b),
      cookies: [],
    });
    sync.transporte.http = async (u, init = {}) => {
      if (u.endsWith("/Login")) return json({ SessionId: "s" });
      if (init.method === "POST") {
        posts.push(u);
        return json({ DocEntry: 77 }, 201);
      }
      if (u.includes("/BusinessPartners?"))
        return json({
          value: [
            {
              CardCode: "F1",
              CardName: "Fornecedor Beta",
              CardType: "cSupplier",
            },
          ],
        });
      if (u.includes("/PurchaseInvoices?"))
        return json({
          value: [
            {
              DocEntry: 4242,
              DocNum: 4242,
              CardCode: "F1",
              DocDate: "2026-12-01",
              DocDueDate: "2026-12-20",
              DocTotal: 150,
            },
          ],
        });
      if (u.includes("/PurchaseInvoices(4242)"))
        return json({ CardCode: "F1" });
      return json({ value: [] });
    };
    const credSap = {
      erp: "sap",
      url: "https://sap.empresa.com.br:50000/b1s/v1",
      companyDb: "SBO_BETA",
      usuario: "manager",
      senha: "s3nha",
      contaBaixa: "1.01.01",
    };
    await call(erp().conectar, credSap);
    const card = async (e = "sap") =>
      (
        await call<{
          conexoes: {
            erp: string;
            recebeBaixas: boolean;
            baixasAguardando: boolean;
            id: string;
            versao: number;
          }[];
        }>(erp().listar, {})
      ).conexoes.find((c) => c.erp === e);
    const visto = async () => {
      const c = await card();
      return { id: c?.id, versao: c?.versao };
    };
    expect(await card()).toMatchObject({
      recebeBaixas: false,
      baixasAguardando: true,
    });
    // Bling and Omie are not beta: payments go back from the start.
    expect(await card("bling")).toMatchObject({
      recebeBaixas: true,
      baixasAguardando: false,
    });
    // Not before the admin has seen a first import.
    await expect(
      call(erp().ligarBaixas, {
        erp: "sap",
        ...(await visto()),
      }),
    ).rejects.toThrow(/primeira sincronização/);
    const linha = async () =>
      (
        await mod.db
          .select()
          .from(schema.erpConexao)
          .where(mod.eq(schema.erpConexao.organizationId, orgA))
      ).find((r) => r.erp === "sap") as typeof schema.erpConexao.$inferSelect;

    await sync.sincronizarConexao(await linha());
    const nota = (await doErp()).find((t) => t.externoId === "sap:pinv:4242");
    expect(nota).toBeDefined();
    expect((await linha()).ultimoResumo).toMatch(/1 títulos/);
    await call(mod.appRouter.pagar.pagar, {
      ids: [nota?.id],
      contaFinanceiraId: await conta(),
      data: "2026-12-15",
    });
    // Paid in Konto, payments off: nothing goes to SAP, no marker.
    await sync.sincronizarConexao(await linha());
    expect(posts).toEqual([]);
    expect(await marcas(nota?.id as string)).toEqual([]);

    const auditoria = async () =>
      (
        await mod.db
          .select()
          .from(mod.auditLog)
          .where(mod.eq(mod.auditLog.entityId, (await linha()).id))
      ).filter((a) => a.action === "ligar_baixas");
    // Only admins turn it on.
    await expect(
      call(
        erp().ligarBaixas,
        {
          erp: "sap",
          ...(await visto()),
        },
        leitor,
      ),
    ).rejects.toThrow();
    expect(await auditoria()).toHaveLength(0);
    await call(erp().ligarBaixas, {
      erp: "sap",
      ...(await visto()),
    });
    const [registro] = await auditoria();
    expect(registro).toMatchObject({
      organizationId: orgA,
      userId: await usuarioAdmin(),
    });
    expect(await card()).toMatchObject({
      recebeBaixas: true,
      baixasAguardando: false,
    });
    // The payment made meanwhile goes now, once.
    await sync.sincronizarConexao(await linha());
    expect(posts.filter((p) => p.endsWith("/VendorPayments"))).toHaveLength(1);
    expect(await marcas(nota?.id as string)).toMatchObject([
      { status: "enviada", externoId: "77" },
    ]);
    // Turning it on again changes nothing and logs nothing.
    await call(erp().ligarBaixas, {
      erp: "sap",
      ...(await visto()),
    });
    expect(await auditoria()).toHaveLength(1);
    // A reconnection (maybe another server) starts import-only again, and
    // what was imported before does not count for the new credentials.
    const vista = await visto();
    await call(erp().conectar, credSap);
    expect(await card()).toMatchObject({ baixasAguardando: true });
    expect((await linha()).ultimaSincronizacao).toBeNull();
    await expect(
      call(erp().ligarBaixas, { erp: "sap", ...(await visto()) }),
    ).rejects.toThrow(/primeira sincronização/);
    await sync.sincronizarConexao(await linha());
    // The admin's screen still showed the old connection: refused.
    await expect(
      call(erp().ligarBaixas, { erp: "sap", ...vista }),
    ).rejects.toThrow(/A conexão mudou/);
    expect(await card()).toMatchObject({ baixasAguardando: true });

    // Disconnected and connected again: versao starts over, but a card of
    // the connection the admin reviewed before is still refused.
    const antiga = await visto();
    await call(erp().desconectar, { erp: "sap" });
    await call(erp().conectar, credSap);
    await mod.db
      .update(schema.erpConexao)
      .set({ versao: antiga.versao as number })
      .where(mod.eq(schema.erpConexao.id, (await linha()).id));
    await sync.sincronizarConexao(await linha());
    await expect(
      call(erp().ligarBaixas, { erp: "sap", ...antiga }),
    ).rejects.toThrow(/A conexão mudou/);
    expect(await card()).toMatchObject({ baixasAguardando: true });

    await call(erp().desconectar, { erp: "sap" });
    sync.transporte.http = omie;
  });

  test("passwords keep their spaces; identifiers and URLs are trimmed", async () => {
    const { credenciaisInput } = await import(
      "./modules/integracao/erp/adaptadores"
    );
    const sap = credenciaisInput.parse({
      erp: "sap",
      url: " https://sap.empresa.com.br:50000 ",
      companyDb: " SBO_A ",
      usuario: " manager ",
      senha: " s3nha ",
    });
    expect(sap).toMatchObject({
      url: "https://sap.empresa.com.br:50000",
      companyDb: "SBO_A",
      usuario: "manager",
      senha: " s3nha ",
    });
    const totvs = credenciaisInput.parse({
      erp: "totvs",
      url: "https://erp.empresa.com.br/rest",
      usuario: "admin",
      senha: "  ",
    });
    expect(totvs).toMatchObject({ senha: "  " });
    expect(
      credenciaisInput.safeParse({
        erp: "totvs",
        url: "https://erp.empresa.com.br/rest",
        usuario: "admin",
        senha: "",
      }).success,
    ).toBe(false);
    // A base address only; a portador id Bling can receive as a number.
    for (const url of [
      "https://erp.empresa.com.br/rest?x=1",
      "https://erp.empresa.com.br/rest#a",
    ])
      expect(
        credenciaisInput.safeParse({
          erp: "totvs",
          url,
          usuario: "admin",
          senha: "s",
        }).success,
      ).toBe(false);
    const bling = (portadorId?: string) =>
      credenciaisInput.safeParse({
        erp: "bling",
        clientId: "c",
        clientSecret: "s",
        portadorId,
      }).success;
    expect(bling("9007199254740993")).toBe(false);
    expect(bling("123")).toBe(true);
    expect(bling(undefined)).toBe(true);
    expect(bling("")).toBe(true);
  });
});
