// Integration test: needs a migrated Postgres.
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("webhooks de saída e limite da API", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  let wh: typeof import("./modules/integracao/webhooks");
  const run = `wh${Date.now()}`;
  let admin: Headers;
  let orgId: string;
  let status = 200;
  const recebidos: { headers: http.IncomingHttpHeaders; body: string }[] = [];
  const servidor = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
    });
    req.on("end", () => {
      recebidos.push({ headers: req.headers, body });
      res.writeHead(status).end();
    });
  });
  const call = async <O = unknown>(fn: unknown, input: unknown) =>
    mod.call(fn as never, input as never, {
      context: await mod.ctx(admin),
    }) as Promise<O>;

  beforeAll(async () => {
    mod = await loadApp(url as string);
    wh = await import("./modules/integracao/webhooks");
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    admin = await mod.signUp(`a${run}@teste.dev`);
    const org = await mod.auth.api.createOrganization({
      headers: admin,
      body: {
        name: run,
        slug: run,
        cnpj: "11222333000181",
        regimeTributario: "simples",
      },
    });
    orgId = org?.id as string;
  });
  afterAll(() => {
    servidor.close();
    delete process.env.WEBHOOK_PERMITIR_LOCAL;
  });

  test("blocks internal addresses unless local receivers are allowed", () => {
    for (const u of [
      "http://example.com/x",
      "https://127.0.0.1/x",
      "https://10.1.2.3/x",
      "https://[::1]/x",
      "https://[::ffff:127.0.0.1]/x",
      "https://[64:ff9b::a9fe:a9fe]/x",
      "https://169.254.169.254/latest",
      "https://user:pw@example.com/",
    ]) {
      expect(wh.urlValida(u)).toBe(false);
    }
    expect(wh.urlValida("https://erp.example.com/hook")).toBe(true);
  });

  test("delivers signed changes, keeps the cursor on failure", async () => {
    process.env.WEBHOOK_PERMITIR_LOCAL = "1";
    const { port } = servidor.address() as AddressInfo;
    const w = mod.appRouter.integracao.webhooks;
    const criado = await call<{ id: string; segredo: string }>(w.criar, {
      url: `http://127.0.0.1:${port}/hook`,
    });
    expect(criado.segredo).toMatch(/^whsec_/);
    expect(await call(w.testar, { id: criado.id })).toMatchObject({
      ok: true,
      status: 200,
    });
    expect(JSON.parse(recebidos.at(-1)?.body ?? "{}").evento).toBe("ping");

    const { webhookEndpoint } = await import(
      "@gestor-financeiro/db/schema/integracao"
    );
    await call(mod.appRouter.pagar.criar, {
      descricao: "Farinha",
      valor: 50_000,
      vencimento: "2026-12-20",
    });
    // Make the endpoint due.
    await mod.db
      .update(webhookEndpoint)
      .set({
        cursor: `${new Date(Date.now() - 3_600_000).toISOString()}_00000000-0000-0000-0000-000000000000`,
        proximaEm: new Date(0),
      })
      .where(mod.eq(webhookEndpoint.id, criado.id));

    status = 500;
    recebidos.length = 0;
    await wh.entregarWebhooks();
    const [falhou] = await mod.db
      .select()
      .from(webhookEndpoint)
      .where(mod.eq(webhookEndpoint.id, criado.id));
    expect(falhou).toMatchObject({
      falhas: 1,
      ultimoStatus: 500,
      ultimoErro: "Resposta HTTP 500",
    });

    status = 200;
    await mod.db
      .update(webhookEndpoint)
      .set({ proximaEm: new Date(0) })
      .where(mod.eq(webhookEndpoint.id, criado.id));
    await wh.entregarWebhooks();
    const ultimo = recebidos.at(-1);
    const corpo = JSON.parse(ultimo?.body ?? "{}");
    expect(corpo).toMatchObject({
      evento: "titulos.alterados",
      empresa: orgId,
    });
    expect(corpo.itens.map((t: { descricao: string }) => t.descricao)).toEqual([
      "Farinha",
    ]);
    const esperado = crypto
      .createHmac("sha256", criado.segredo)
      .update(`${ultimo?.headers["x-gf-timestamp"]}.${ultimo?.body}`)
      .digest("hex");
    expect(ultimo?.headers["x-gf-assinatura"]).toBe(`sha256=${esperado}`);
    const [ok] = await mod.db
      .select()
      .from(webhookEndpoint)
      .where(mod.eq(webhookEndpoint.id, criado.id));
    expect(ok).toMatchObject({ falhas: 0, cursor: corpo.proximo });

    const log = await call<{ operacao: string; ok: boolean }[]>(
      mod.appRouter.integracao.log,
      {},
    );
    expect(
      log.filter((l) => l.operacao === "webhook").map((l) => l.ok),
    ).toEqual([true, false]);
    await call(w.remover, { id: criado.id });
    expect(await call(w.listar, {})).toEqual([]);
  });

  test("API keys: 300 requests per minute, shared in Postgres", async () => {
    const { dentroDoLimite, LIMITE_POR_MINUTO } = await import(
      "./modules/integracao/api"
    );
    const { chaveApi } = await import(
      "@gestor-financeiro/db/schema/integracao"
    );
    const [chave] = await mod.db
      .insert(chaveApi)
      .values({ organizationId: orgId, nome: "t", prefixo: "gf_t", hash: run })
      .returning();
    const id = chave?.id as string;
    const t0 = new Date("2026-12-14T10:00:05Z");
    // Concurrent requests (as from several instances): exactly 300 pass.
    const r = await Promise.all(
      Array.from({ length: LIMITE_POR_MINUTO + 20 }, () =>
        dentroDoLimite(id, t0),
      ),
    );
    expect(r.filter(Boolean)).toHaveLength(LIMITE_POR_MINUTO);
    expect(await dentroDoLimite(id, new Date("2026-12-14T10:00:59Z"))).toBe(
      false,
    );
    // Next minute: a new window.
    expect(await dentroDoLimite(id, new Date("2026-12-14T10:01:00Z"))).toBe(
      true,
    );
    // Without a time, the database clock decides.
    expect(await dentroDoLimite(id)).toBe(true);
  });
});
