// Integration test: payments going back to an ERP, against a fake adapter
// driven test by test. Needs a migrated Postgres.
import { beforeAll, describe, expect, test } from "vitest";
import type { Adaptador, Baixa } from "./modules/integracao/erp/tipos";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("baixas devolvidas ao ERP", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  let baixas: typeof import("./modules/integracao/erp/baixas");
  let tipos: typeof import("./modules/integracao/erp/tipos");
  let schema: typeof import("@gestor-financeiro/db/schema/integracao");
  let pagar: typeof import("@gestor-financeiro/db/schema/pagar");
  const run = `bx${Date.now()}`;
  let admin: Headers;
  let org: string;

  beforeAll(async () => {
    mod = await loadApp(url as string);
    baixas = await import("./modules/integracao/erp/baixas");
    tipos = await import("./modules/integracao/erp/tipos");
    schema = await import("@gestor-financeiro/db/schema/integracao");
    pagar = await import("@gestor-financeiro/db/schema/pagar");
    admin = await mod.signUp(`a${run}@teste.dev`);
    org = (
      await mod.auth.api.createOrganization({
        headers: admin,
        body: {
          name: run,
          slug: run,
          cnpj: "11222333000181",
          regimeTributario: "simples",
        },
      })
    )?.id as string;
  });

  const call = async <O = unknown>(fn: unknown, input: unknown) =>
    mod.call(fn as never, input as never, {
      context: await mod.ctx(admin),
    }) as Promise<O>;
  let conta: string | undefined;
  /** Pays (or, with null, reverses) the título in Konto. */
  const pagarEm = async (id: string, dia: string | null) => {
    if (!dia) return call(mod.appRouter.pagar.estornar, { id });
    conta ??= (
      await call<{ id: string }>(mod.appRouter.tesouraria.conta.criar, {
        nome: "Banco",
        tipo: "corrente",
        saldoInicial: 0,
        dataSaldoInicial: "2026-01-01",
      })
    ).id;
    return call(mod.appRouter.pagar.pagar, {
      ids: [id],
      contaFinanceiraId: conta,
      data: dia,
    });
  };
  /** A título imported from `erp`, paid in Konto on `pago`. */
  const titulo = async (
    erp: string,
    pago: string | null = "2026-12-10",
    n = 1,
  ) => {
    const [{ id }] = await call<[{ id: string }]>(mod.appRouter.pagar.criar, {
      descricao: `Insumo ${erp}`,
      valor: 10_000,
      vencimento: "2026-12-10",
    });
    // Owner pool: externo_id is written only by the integrations.
    await mod.db
      .update(pagar.titulo)
      .set({ externoId: `${erp}:${n}`, erpOrigem: erp, erpConta: "A" })
      .where(mod.eq(pagar.titulo.id, id));
    if (pago) await pagarEm(id, pago);
    return id;
  };
  const marcas = (id: string) =>
    mod.withTenant(org, (tx) =>
      tx
        .select()
        .from(schema.erpBaixa)
        .where(mod.eq(schema.erpBaixa.tituloId, id))
        .orderBy(schema.erpBaixa.createdAt),
    );
  const rodar = (
    erp: string,
    a: Adaptador,
    log: Parameters<typeof baixas.devolverBaixas>[3] = async () => {},
    cursorBaixas: string | null = null,
    conta = "A",
  ) =>
    baixas.devolverBaixas(
      { organizationId: org, erp, conta, cursorBaixas },
      a,
      async () => {},
      log,
    );
  /** A cursor past every change so far: only pending markers are seen. */
  const agora = () =>
    `${new Date(Date.now() + 1000).toISOString()}_00000000-0000-0000-0000-000000000000`;
  /** An ERP that records what it got and answers from `responde`. */
  const falso = (extra: Partial<Adaptador> = {}) => {
    const recebidas: Baixa[] = [];
    const estornadas: Baixa[] = [];
    let responde: () => void = () => {};
    const a: Adaptador = {
      testar: async () => "ok",
      importar: async () => ({ pessoas: [], titulos: [], truncados: [] }),
      async baixar(b) {
        recebidas.push(b);
        responde();
        return { baixaId: `B${recebidas.length}` };
      },
      async estornar(b) {
        estornadas.push(b);
      },
      async procurar(b) {
        const i = recebidas.findIndex((r) => r.codigo === b.codigo);
        return i < 0 ? null : `B${i + 1}`;
      },
      ...extra,
    };
    return {
      a,
      recebidas,
      estornadas,
      responder: (fn: () => void) => {
        responde = fn;
      },
    };
  };
  /** What a gateway answers when the ERP behind it may have committed. */
  const gateway = () =>
    tipos.ler(
      { status: 502, texto: "<html>Bad Gateway</html>", cookies: [] },
      "ERP",
    );

  test("a gateway error is uncertain: looked up before any second send", async () => {
    const id = await titulo("g1");
    const erp = falso();
    // Lands in the ERP, but the answer is a 502.
    erp.responder(gateway);
    const r = await rodar("g1", erp.a);
    expect(r.enviadas).toBe(0);
    expect((await marcas(id))[0]).toMatchObject({ status: "enviando" });

    erp.responder(() => {});
    const logs: [string, boolean][] = [];
    const r2 = await rodar("g1", erp.a, async (op, ok) => {
      logs.push([op, ok]);
    });
    expect(r2.enviadas).toBe(1);
    expect(erp.recebidas).toHaveLength(1);
    // Found in the ERP: settled, and no longer looks like a failed reversal.
    expect((await marcas(id))[0]).toMatchObject({
      status: "enviada",
      externoId: "B1",
      erro: null,
    });
    expect(logs).toEqual([["erp:g1:baixa", true]]);

    // An ERP that can neither dedupe nor be asked: checked by hand.
    const id2 = await titulo("g2");
    const cego = falso({ procurar: undefined });
    cego.responder(gateway);
    await rodar("g2", cego.a);
    expect((await marcas(id2))[0]).toMatchObject({ status: "incerta" });
    cego.responder(() => {});
    await rodar("g2", cego.a);
    expect(cego.recebidas).toHaveLength(1);
  });

  test("a refused cancel of an unanswered send keeps it and blocks the new one", async () => {
    const id = await titulo("c1");
    let estorno: () => void = () => {};
    const erp = falso({
      procurar: undefined,
      idempotente: true,
      async estornar(b) {
        erp.estornadas.push(b);
        estorno();
      },
    });
    erp.responder(() => {
      throw new Error("socket hang up");
    });
    await rodar("c1", erp.a);
    expect((await marcas(id))[0]).toMatchObject({ status: "enviando" });

    // Reversed and paid on another day; the ERP throttles the cancel.
    await pagarEm(id, null);
    await pagarEm(id, "2026-12-11");
    erp.responder(() => {});
    estorno = () => {
      throw new tipos.ErroErp("Limite de requisições do ERP atingido.");
    };
    await rodar("c1", erp.a);
    expect((await marcas(id)).map((m) => [m.pagoEm, m.status])).toEqual([
      ["2026-12-10", "enviando"],
    ]);
    expect(erp.recebidas).toHaveLength(1);

    // The ERP says the code is not there: undone, the new one goes.
    estorno = () => {
      throw new tipos.ErroErp("Baixa não encontrada.");
    };
    await rodar("c1", erp.a);
    expect((await marcas(id)).map((m) => [m.pagoEm, m.status])).toEqual([
      ["2026-12-10", "estornada"],
      ["2026-12-11", "enviada"],
    ]);
  });

  test("a log that fails to save leaves an accepted payment sent", async () => {
    const id = await titulo("l1");
    const erp = falso();
    const r = await rodar("l1", erp.a, async () => {
      throw new Error("integracao_log indisponível");
    });
    expect(r.enviadas).toBe(1);
    expect(r.avisos.join()).toMatch(/registro não gravado/);
    expect((await marcas(id))[0]).toMatchObject({ status: "enviada" });
    await rodar("l1", erp.a);
    expect(erp.recebidas).toHaveLength(1);
  });

  test("an unresolved old payment blocks the new one", async () => {
    // Unknown whether it landed, and the ERP cannot be asked.
    const id = await titulo("u1");
    const cego = falso({ procurar: undefined });
    cego.responder(gateway);
    await rodar("u1", cego.a);
    await pagarEm(id, null);
    await pagarEm(id, "2026-12-11");
    cego.responder(() => {});
    for (const _ of [1, 2]) {
      const r = await rodar("u1", cego.a);
      expect(r.avisos.join()).toMatch(/confira no ERP/);
    }
    expect(cego.recebidas).toHaveLength(1);
    expect((await marcas(id)).map((m) => m.status)).toEqual(["incerta"]);

    // Sent, but this ERP has no reversal API: undone there by hand first.
    const id2 = await titulo("u2");
    const manual = falso({ estornar: undefined });
    await rodar("u2", manual.a);
    await pagarEm(id2, null);
    await pagarEm(id2, "2026-12-11");
    for (const _ of [1, 2]) {
      const r = await rodar("u2", manual.a);
      expect(r.avisos.join()).toMatch(/estorne no ERP/);
    }
    expect(manual.recebidas).toHaveLength(1);
    expect((await marcas(id2)).map((m) => m.status)).toEqual(["enviada"]);
  });

  test("a reversal that fails is tried again before the new payment", async () => {
    const id = await titulo("r1");
    let falha = true;
    const erp = falso({
      async estornar(b) {
        if (falha) throw new Error("connect ETIMEDOUT");
        erp.estornadas.push(b);
      },
    });
    await rodar("r1", erp.a);
    await pagarEm(id, null);
    await pagarEm(id, "2026-12-11");
    await rodar("r1", erp.a);
    expect(erp.recebidas).toHaveLength(1);
    // No change to the título since: the pending scan still retries it.
    falha = false;
    await rodar("r1", erp.a, undefined, agora());
    expect(erp.estornadas).toHaveLength(1);
    expect((await marcas(id)).map((m) => [m.pagoEm, m.status])).toEqual([
      ["2026-12-10", "estornada"],
      ["2026-12-11", "enviada"],
    ]);
  });

  test("a reversal without answer is looked up, not taken as moot", async () => {
    // The ERP cancels it, but the answer is a 504.
    const canceladas = new Set<string>();
    const erp = falso({
      async estornar(b) {
        canceladas.add(b.codigo);
        gateway();
      },
    });
    const achar = erp.a.procurar;
    erp.a.procurar = async (b) =>
      canceladas.has(b.codigo) ? null : ((await achar?.(b)) ?? null);
    const id = await titulo("va");
    await rodar("va", erp.a);
    await pagarEm(id, null);
    await rodar("va", erp.a);
    expect((await marcas(id))[0]).toMatchObject({ status: "incerta" });

    // Paid again exactly as before: the ERP no longer has it, so it goes
    // again instead of the marker being declared clean.
    await pagarEm(id, "2026-12-10");
    const r = await rodar("va", erp.a);
    expect(r.enviadas).toBe(1);
    expect(erp.recebidas).toHaveLength(2);
    expect((await marcas(id))[0]).toMatchObject({
      status: "enviada",
      erro: null,
    });

    // Not cancelled after all: found in the ERP, nothing sent again.
    const outro = falso({ estornar: async () => gateway() });
    const id2 = await titulo("vb");
    await rodar("vb", outro.a);
    await pagarEm(id2, null);
    await rodar("vb", outro.a);
    await pagarEm(id2, "2026-12-10");
    await rodar("vb", outro.a);
    expect(outro.recebidas).toHaveLength(1);
    expect((await marcas(id2))[0]).toMatchObject({
      status: "enviada",
      externoId: "B1",
      erro: null,
    });
  });

  test("a lookup that fails holds its título only", async () => {
    // A send without answer, then the ERP fails the lookup for that título.
    const preso = await titulo("p1");
    const erp = falso();
    erp.responder(() => {
      throw new Error("socket hang up");
    });
    await rodar("p1", erp.a);
    erp.responder(() => {});
    erp.a.procurar = async () => {
      throw new tipos.ErroErp("O ERP não encontrou o endereço (HTTP 404)");
    };
    const livre = await titulo("p1", "2026-12-10", 2);
    const r = await rodar("p1", erp.a);
    expect(r.avisos.join()).toMatch(/HTTP 404/);
    expect((await marcas(preso))[0]).toMatchObject({ status: "enviando" });
    expect((await marcas(livre))[0]).toMatchObject({ status: "enviada" });

    // Reconnecting is about the whole connection: it still stops the run.
    erp.a.procurar = async () => {
      throw new tipos.ErroErp("Autorize de novo", "reconectar");
    };
    await expect(rodar("p1", erp.a)).rejects.toThrow(/Autorize de novo/);
  });

  test("pending payments stay with the ERP account they were sent to", async () => {
    // Sent to account A, no answer came back.
    const pendente = await titulo("k1");
    const contaA = falso();
    contaA.responder(() => {
      throw new Error("socket hang up");
    });
    await rodar("k1", contaA.a);
    expect((await marcas(pendente))[0]).toMatchObject({
      status: "enviando",
      conta: "A",
    });

    // The company now connects account B: A's pending send is not looked
    // up nor sent there, and a reversal is not tried in B either.
    const contaB = falso();
    await rodar("k1", contaB.a, undefined, agora(), "B");
    await pagarEm(pendente, null);
    await pagarEm(pendente, "2026-12-11");
    const r = await rodar("k1", contaB.a, undefined, null, "B");
    expect(r.avisos.join()).toMatch(/outra conta do ERP/);
    expect(contaB.recebidas).toEqual([]);
    expect(contaB.estornadas).toEqual([]);
    expect((await marcas(pendente)).map((m) => m.conta)).toEqual(["A"]);

    // Same account, rotated secret: same conta, business as usual.
    const { contaDe } = await import("./modules/integracao/erp/adaptadores");
    const omie = (appSecret: string) =>
      contaDe({ erp: "omie", appKey: "123", appSecret });
    expect(omie("velho")).toBe(omie("novo"));
    expect(contaDe({ erp: "omie", appKey: "456", appSecret: "x" })).not.toBe(
      omie("x"),
    );
    const sap = (companyDb: string, senha: string) =>
      contaDe({
        erp: "sap",
        url: "https://sap.empresa.com.br:50000",
        companyDb,
        usuario: "manager",
        senha,
      });
    expect(sap("SBO_A", "1")).toBe(sap("sbo_a", "2"));
    expect(sap("SBO_A", "1")).not.toBe(sap("SBO_B", "1"));
    // The same Service Layer typed with a trailing slash: same account.
    const comBarra = contaDe({
      erp: "sap",
      url: "https://sap.empresa.com.br:50000/",
      companyDb: "SBO_A",
      usuario: "manager",
      senha: "1",
    });
    expect(comBarra).toBe(sap("SBO_A", "1"));
    // Host case and an explicit default port: still the same server. The
    // path keeps its case: /ERP and /erp may be different instances.
    const totvs = (url: string) =>
      contaDe({ erp: "totvs", url, usuario: "u", senha: "s" });
    expect(totvs("https://ERP.Empresa.com.br:443/rest/")).toBe(
      totvs("https://erp.empresa.com.br/rest"),
    );
    expect(totvs("https://erp.empresa.com.br/ERP")).not.toBe(
      totvs("https://erp.empresa.com.br/erp"),
    );
  });

  test("only títulos this connector imported get a payment back", async () => {
    // Same-looking ids that the connector did not import: one from before
    // the API refused the prefix, one imported by another connector.
    const solto = await titulo("o1");
    const alheio = await titulo("o1", "2026-12-10", 2);
    await mod.db
      .update(pagar.titulo)
      .set({ erpOrigem: null })
      .where(mod.eq(pagar.titulo.id, solto));
    await mod.db
      .update(pagar.titulo)
      .set({ erpOrigem: "outro" })
      .where(mod.eq(pagar.titulo.id, alheio));
    const proprio = await titulo("o1", "2026-12-10", 3);
    const erp = falso();
    const r = await rodar("o1", erp.a);
    expect(r.enviadas).toBe(1);
    expect(erp.recebidas.map((b) => b.externoId)).toEqual(["o1:3"]);
    expect(await marcas(solto)).toEqual([]);
    expect(await marcas(alheio)).toEqual([]);
    expect((await marcas(proprio))[0]).toMatchObject({ status: "enviada" });
  });

  test("a título of another ERP account never gets a payment there", async () => {
    // Imported from account A and paid in Konto, never sent: the company
    // now connects account B, where the same id is another document.
    const id = await titulo("oc");
    const contaB = falso();
    const r = await rodar("oc", contaB.a, undefined, null, "B");
    expect(contaB.recebidas).toEqual([]);
    expect(await marcas(id)).toEqual([]);
    expect(r.avisos.join()).toMatch(/outra conta do ERP/);
  });

  test("a payment that keeps failing is reported on every sync, never dropped", async () => {
    // Refused every time (a clear answer from the ERP).
    const recusa = await titulo("t1");
    const recusado = falso();
    recusado.responder(() => {
      throw new tipos.ErroErp("Conta bloqueada no ERP");
    });
    for (let i = 0; i < 7; i++) {
      const r = await rodar("t1", recusado.a, undefined, i ? agora() : null);
      expect(r.avisos.join()).toMatch(/Conta bloqueada/);
    }
    expect(recusado.recebidas).toHaveLength(5);
    expect((await marcas(recusa))[0]).toMatchObject({ status: "falhou" });

    // No answer every time: after 5 sends it waits for someone to check.
    const mudo = await titulo("t2");
    const semResposta = falso({ procurar: async () => null });
    semResposta.responder(gateway);
    for (let i = 0; i < 5; i++)
      await rodar("t2", semResposta.a, undefined, i ? agora() : null);
    for (let i = 0; i < 2; i++) {
      const r = await rodar("t2", semResposta.a, undefined, agora());
      expect(r.avisos.join()).toMatch(/confira no ERP.*5 envios sem resposta/);
    }
    expect(semResposta.recebidas).toHaveLength(5);
    expect((await marcas(mudo))[0]).toMatchObject({ status: "incerta" });
  });

  test("a revoked authorization stops the run as reconectar, spending nothing", async () => {
    const revogada = () => {
      throw new tipos.ErroErp("O Bling revogou a autorização", "reconectar");
    };
    // The payment: refresh refused before it went out.
    const id = await titulo("rv1");
    const erp = falso();
    erp.responder(revogada);
    await expect(rodar("rv1", erp.a)).rejects.toMatchObject({
      codigo: "reconectar",
    });
    expect((await marcas(id))[0]).toMatchObject({
      status: "enviando",
      tentativas: 0,
    });
    // Authorized again: looked up, then sent once.
    erp.responder(() => {});
    expect((await rodar("rv1", erp.a, undefined, agora())).enviadas).toBe(1);

    // The reversal: the old payment stays as sent, nothing is replaced.
    let estorno: () => void = revogada;
    const erp2 = falso({
      async estornar() {
        estorno();
      },
    });
    const id2 = await titulo("rv2");
    await rodar("rv2", erp2.a);
    await pagarEm(id2, null);
    await pagarEm(id2, "2026-12-12");
    await expect(rodar("rv2", erp2.a)).rejects.toMatchObject({
      codigo: "reconectar",
    });
    expect(await marcas(id2)).toMatchObject([
      { status: "enviada", erro: null },
    ]);
    expect(erp2.recebidas).toHaveLength(1);
    estorno = () => {};
    await rodar("rv2", erp2.a);
    expect((await marcas(id2)).map((m) => m.status)).toEqual([
      "estornada",
      "enviada",
    ]);
  });

  test("another ERP account's scan does not move this account's cursor", async () => {
    // Where the connection started: payments from here on go back.
    const inicio = `${new Date(Date.now() - 1000).toISOString()}_00000000-0000-0000-0000-000000000000`;
    const id = await titulo("cu1");
    const erp = falso();
    let salvo = inicio;
    const rodarComo = (conta: string) =>
      baixas.devolverBaixas(
        { organizationId: org, erp: "cu1", conta, cursorBaixas: salvo },
        erp.a,
        async (c) => {
          salvo = c;
        },
        async () => {},
      );
    // Account B (credentials replaced) skips A's título and moves on.
    const b = await rodarComo("B");
    expect(b.avisos.join()).toMatch(/outra conta do ERP/);
    expect(erp.recebidas).toEqual([]);
    expect(baixas.cursores(salvo).B).toBeTruthy();
    // A, connected again, still finds the payment made meanwhile.
    expect((await rodarComo("A")).enviadas).toBe(1);
    expect(erp.recebidas).toHaveLength(1);
    expect((await marcas(id))[0]).toMatchObject({ status: "enviada" });
  });

  test("an old payment no sync can undo waits for the admin, then the new one goes", async () => {
    // Accepted without its id: looked up by our code right away.
    const achado = await titulo("bling", "2026-12-10", 70);
    let achavel = true;
    const enviados: Baixa[] = [];
    const a = falso({
      async baixar(b) {
        enviados.push(b);
        return { baixaId: null };
      },
      async procurar(b) {
        return achavel && enviados.some((e) => e.codigo === b.codigo)
          ? "P1"
          : null;
      },
      async estornar(b) {
        // As Bling: no id and not found under our code (undone by hand).
        if (!b.baixaId)
          throw new tipos.ErroErp(
            "Não achei esta baixa no Bling para estornar",
          );
      },
    }).a;
    await rodar("bling", a);
    expect((await marcas(achado))[0]).toMatchObject({
      status: "enviada",
      externoId: "P1",
    });

    // Never found: the reversal cannot happen and the new payment waits.
    achavel = false;
    const id = await titulo("bling", "2026-12-10", 71);
    await rodar("bling", a);
    expect((await marcas(id))[0]).toMatchObject({ externoId: null });
    await pagarEm(id, null);
    await pagarEm(id, "2026-12-12");
    const r = await rodar("bling", a);
    expect(r.avisos.join()).toMatch(/Não achei esta baixa/);
    expect(enviados).toHaveLength(2);
    const lista = await mod.withTenant(org, (tx) =>
      baixas.aConferir(tx, "bling"),
    );
    expect(lista).toEqual([
      expect.objectContaining({ tituloId: id, pagoEm: "2026-12-10" }),
    ]);
    // Undone by hand in Bling, confirmed here: the new payment goes.
    const confirmar = (marca: string) =>
      call(mod.appRouter.integracao.erp.confirmarEstorno, {
        erp: "bling",
        id: marca,
      });
    await confirmar(lista[0]?.id as string);
    await expect(confirmar(lista[0]?.id as string)).rejects.toThrow(
      /não está pendente/,
    );
    await rodar("bling", a);
    expect(enviados).toHaveLength(3);
    const [velha, nova] = await marcas(id);
    expect(velha).toMatchObject({ status: "estorno_manual", erro: null });
    expect(nova).toMatchObject({ status: "enviada", pagoEm: "2026-12-12" });
    // The payment Konto still wants is never offered.
    await expect(confirmar(nova?.id as string)).rejects.toThrow(
      /não está pendente/,
    );
  });

  test("no payment starts once the connection changed", async () => {
    await titulo("s1");
    const erp = falso();
    const r = await baixas.devolverBaixas(
      { organizationId: org, erp: "s1", conta: "A", cursorBaixas: null },
      erp.a,
      async () => {},
      async () => {},
      async () => false,
    );
    expect(r.enviadas).toBe(0);
    expect(erp.recebidas).toEqual([]);
  });
});
