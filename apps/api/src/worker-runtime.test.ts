// The Cloudflare Worker paths, run on Node: the per-request db and the fetch
// transport of webhooks/ERP requests. Needs a migrated Postgres.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("runtime do Worker", () => {
  let base = "";
  const servidor = http.createServer((req, res) => {
    if (req.url === "/redirect") {
      res.writeHead(302, { Location: "http://127.0.0.1:1/" }).end();
    } else if (req.url === "/grande") {
      const mb = Buffer.alloc(1024 * 1024, 97);
      res.writeHead(200);
      for (let i = 0; i < 11; i++) res.write(mb);
      res.end();
    } else {
      res
        .writeHead(201, { "Set-Cookie": ["a=1", "ROUTEID=.n1; path=/"] })
        .end('{"ok":true}');
    }
  });

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: url,
      SKIP_ENV_VALIDATION: "1",
      WEBHOOK_PERMITIR_LOCAL: "1",
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    delete process.env.WEBHOOK_PERMITIR_LOCAL;
    vi.unstubAllGlobals();
    servidor.close();
  });

  test("comDb: db usa o pool do request dentro e o global fora", async () => {
    const { comDb, db } = await import("@gestor-financeiro/db");
    const { sql } = await import("drizzle-orm");
    const banco = async () =>
      (await db.execute<{ d: string }>(sql`select current_database() as d`))
        .rows[0]?.d;
    const nome = new URL(url as string).pathname.slice(1);
    expect(await banco()).toBe(nome);
    // A URL that cannot connect proves every db use inside goes to its pool.
    await expect(
      comDb("postgresql://x:y@127.0.0.1:1/nada", banco),
    ).rejects.toThrow();
    expect(await comDb(url as string, banco)).toBe(nome);
    // withTenant (set local role) runs on the request pool too.
    const { withTenant } = await import("@gestor-financeiro/db/tenant");
    const papel = await comDb(url as string, () =>
      withTenant("org-x", async (tx) => {
        const r = await tx.execute<{ r: string }>(sql`select current_user r`);
        return r.rows[0]?.r;
      }),
    );
    expect(papel).toBe("app_tenant");
  });

  test("pedir/enviar por fetch: sem redirect, limite de 10 MB, cookies", async () => {
    vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
    vi.resetModules();
    const { pedir, enviar } = await import("./modules/integracao/webhooks");
    const r = await pedir(`${base}/ok`);
    expect(r).toMatchObject({ status: 201, texto: '{"ok":true}' });
    expect(r.cookies).toContain("ROUTEID=.n1; path=/");
    expect((await pedir(`${base}/redirect`)).status).toBe(302);
    await expect(pedir(`${base}/grande`)).rejects.toThrow("10 MB");
    expect(await enviar(`${base}/ok`, "s", { a: 1 })).toBe(201);
    // urlValida still runs first: private IP literals and plain http refused.
    delete process.env.WEBHOOK_PERMITIR_LOCAL;
    await expect(pedir("https://10.0.0.1/x")).rejects.toThrow(
      "URL não permitida",
    );
    await expect(pedir(`${base}/ok`)).rejects.toThrow("URL não permitida");
  });
});
