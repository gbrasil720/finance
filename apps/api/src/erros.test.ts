// Transient failures: how they are told apart, what the person gets back,
// and which ones the server tries again by itself.
import net from "node:net";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;
// ./index reads the env on import, before loadApp runs.
Object.assign(process.env, {
  SKIP_ENV_VALIDATION: "1",
  DATABASE_URL: url ?? "postgresql://localhost/nenhum",
});

/** A Postgres error as drizzle throws it: the driver error as the cause. */
const pg = (code: string) =>
  Object.assign(new Error("Failed query: update ..."), {
    cause: Object.assign(new Error("deadlock detected"), { code }),
  });

describe("classificação", async () => {
  const { transitorio, desfeitaPeloBanco, falhaDeRede } = await import(
    "@gestor-financeiro/db/erros"
  );

  test("database hiccups and network failures are transient", () => {
    for (const e of [
      pg("40001"),
      pg("40P01"),
      pg("57P01"),
      pg("53300"),
      pg("08006"),
      Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }),
      new Error("Connection terminated unexpectedly"),
      new Error("timeout exceeded when trying to connect"),
      new DOMException("The operation timed out.", "TimeoutError"),
      new TypeError("fetch failed"),
    ]) {
      expect(transitorio(e), String(e)).toBe(true);
    }
  });

  test("request and programming errors are not", () => {
    for (const e of [
      pg("23505"),
      pg("23503"),
      pg("42P01"),
      new Error("boom"),
      new TypeError("x is undefined"),
      null,
      "texto",
    ]) {
      expect(transitorio(e), String(e)).toBe(false);
    }
  });

  test("only a rollback by Postgres counts as undone", () => {
    expect(desfeitaPeloBanco(pg("40001"))).toBe(true);
    expect(desfeitaPeloBanco(pg("40P01"))).toBe(true);
    expect(desfeitaPeloBanco(pg("08006"))).toBe(false);
    expect(falhaDeRede(pg("40001"))).toBe(false);
  });
});

describe("resposta", async () => {
  const { erroPublico } = await import("./index");
  const { ORPCError } = await import("@orpc/server");

  test("a transient failure is a 503 to try again", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const e = erroPublico(pg("40P01"));
    expect(e.status).toBe(503);
    expect(e.code).toBe("SERVICE_UNAVAILABLE");
    expect(e.message).toMatch(/Tente de novo/);
    // What the browser waits before trying again, as in Retry-After.
    expect(e.data).toEqual({ retryAfter: 5 });
  });

  test("an unexpected one is a 500 with a reference, nothing internal", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const e = erroPublico(new Error("relation secreta does not exist"));
    expect(e.status).toBe(500);
    const ref = (e.data as { referencia: string }).referencia;
    expect(ref).toMatch(/^[0-9A-F]{8}$/);
    expect(e.message).toContain(`código ${ref}`);
    expect(e.message).not.toMatch(/secreta/);
    // The log line carries the same reference and the real cause.
    expect(log).toHaveBeenCalledWith(`erro ${ref}`, expect.any(Error));
  });

  test("our own errors pass through", () => {
    const e = new ORPCError("CONFLICT", { message: "Já existe" });
    expect(erroPublico(e)).toBe(e);
  });
});

describe.skipIf(!url)("repetição", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  let org: string;
  let headers: Headers;
  const run = `err${Date.now()}`;

  beforeAll(async () => {
    mod = await loadApp(url as string);
    headers = await mod.signUp(`${run}@teste.dev`);
    const criada = await mod.auth.api.createOrganization({
      headers,
      body: { name: run, slug: run },
    });
    org = criada?.id as string;
  });
  afterAll(() => vi.restoreAllMocks());

  test("a transaction Postgres undid runs again only when asked", async () => {
    let n = 0;
    const falhaUmaVez = async () => {
      if (++n === 1) throw pg("40001");
      return "ok";
    };
    expect(await mod.withTenant(org, falhaUmaVez, { repetir: true })).toBe(
      "ok",
    );
    expect(n).toBe(2);

    n = 0;
    await expect(mod.withTenant(org, falhaUmaVez)).rejects.toThrow();
    expect(n).toBe(1);

    // At most three runs, then the error goes up.
    n = 0;
    await expect(
      mod.withTenant(
        org,
        async () => {
          n++;
          throw pg("40P01");
        },
        { repetir: true },
      ),
    ).rejects.toThrow();
    expect(n).toBe(3);
  });

  test("a connection that never opened is tried again, then a 503", async () => {
    const { comDb } = await import("@gestor-financeiro/db");
    // Accepts and drops every connection: Postgres gone mid-handshake.
    let conexoes = 0;
    const caido = net.createServer((s) => {
      conexoes++;
      s.destroy();
    });
    await new Promise<void>((r) => caido.listen(0, "127.0.0.1", r));
    const { port } = caido.address() as net.AddressInfo;
    const fn = vi.fn();
    try {
      const e = await comDb(`postgresql://x:y@127.0.0.1:${port}/x`, () =>
        mod.withTenant(org, fn),
      ).catch((e: unknown) => e);
      expect(fn).not.toHaveBeenCalled();
      expect(conexoes).toBe(3);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { erroPublico } = await import("./index");
      expect(erroPublico(e).status).toBe(503);
    } finally {
      caido.close();
    }
  });

  test("a write whose COMMIT dropped is uncertain: a 500, not 'try again'", async () => {
    // A deferred trigger kills its own backend at COMMIT, after the insert.
    await mod.db.execute(sql`
      create table if not exists teste_incerto (id int);
      grant insert on teste_incerto to app_tenant;
      create or replace function teste_derruba() returns trigger
        language plpgsql security definer as $$
        begin perform pg_terminate_backend(pg_backend_pid()); return null; end $$;
      drop trigger if exists derruba on teste_incerto;
      create constraint trigger derruba after insert on teste_incerto
        deferrable initially deferred for each row
        execute function teste_derruba();
    `);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      let n = 0;
      const e = await mod
        .withTenant(
          org,
          async (tx) => {
            n++;
            await tx.execute(sql`insert into teste_incerto values (1)`);
          },
          { repetir: true },
        )
        .catch((e: unknown) => e);
      const { ResultadoIncerto, transitorio } = await import(
        "@gestor-financeiro/db/erros"
      );
      expect(e).toBeInstanceOf(ResultadoIncerto);
      expect(transitorio(e)).toBe(false);
      expect(n).toBe(1);
      const { erroPublico } = await import("./index");
      const r = erroPublico(e);
      expect(r.status).toBe(500);
      expect(r.message).toMatch(
        /^Não sabemos se a operação foi concluída\. Confira antes de repetir \(código [0-9A-F]{8}\)\.$/,
      );
    } finally {
      log.mockRestore();
      await mod.db.execute(
        sql`drop table teste_incerto; drop function teste_derruba()`,
      );
    }
  });

  test("a connection lost mid-read is still a 503", async () => {
    let n = 0;
    const e = await mod
      .withTenant(org, async (tx) => {
        n++;
        await tx.execute(sql`select 1`);
        throw Object.assign(new Error("read ECONNRESET"), {
          code: "ECONNRESET",
        });
      })
      .catch((e: unknown) => e);
    expect(n).toBe(1);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { erroPublico } = await import("./index");
    expect(erroPublico(e).status).toBe(503);
  });

  describe("Better Auth", () => {
    /** /api/auth/* as app.ts serves it. */
    const rota = async (caminho: string, body?: object) => {
      const { comFalhaDoBanco } = await import("@gestor-financeiro/db");
      const h = new Headers(headers);
      h.set("origin", "http://localhost:3001");
      h.set("content-type", "application/json");
      const req = new Request(`http://localhost:3000/api/auth/${caminho}`, {
        method: body ? "POST" : "GET",
        headers: h,
        body: body && JSON.stringify(body),
      });
      return comFalhaDoBanco(req.method === "POST", () =>
        mod.auth.handler(req),
      );
    };
    const criarEmpresa = (nome: string) =>
      rota("organization/create", { name: nome, slug: nome });
    /** Runs fn on a database reached through handler; what it threw. */
    const via = async (
      handler: (s: net.Socket) => void,
      fn: () => Promise<unknown>,
    ) => {
      const { comDb } = await import("@gestor-financeiro/db");
      const servidor = net.createServer(handler);
      await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
      const u = new URL(url as string);
      u.hostname = "127.0.0.1";
      u.port = String((servidor.address() as net.AddressInfo).port);
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        return await comDb(u.toString(), fn).then(
          (r) => r,
          (e: unknown) => e,
        );
      } finally {
        log.mockRestore();
        servidor.close();
      }
    };
    const caido = (s: net.Socket) => s.destroy();

    test("a POST that lost the database after a query is uncertain", async () => {
      // Forwards to Postgres, and drops the connection that sends the insert.
      const alvo = new URL(url as string);
      let derrubou = false;
      const e = await via(
        (c) => {
          const s = net.connect(Number(alvo.port || 5432), alvo.hostname);
          c.on("data", (d) => {
            if (d.includes('insert into "organization"')) {
              derrubou = true;
              c.destroy();
            } else s.write(d);
          });
          s.on("data", (d) => c.write(d));
          for (const x of [c, s]) x.on("error", () => {});
          c.on("close", () => s.destroy());
          s.on("close", () => c.destroy());
        },
        () => criarEmpresa(`${run}-incerta`),
      );
      expect(derrubou).toBe(true);
      const { ResultadoIncerto } = await import("@gestor-financeiro/db/erros");
      expect(e).toBeInstanceOf(ResultadoIncerto);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { erroPublico } = await import("./index");
      const r = erroPublico(e);
      expect(r.status).toBe(500);
      expect(r.message).toMatch(/^Não sabemos se a operação foi concluída/);
    });

    test("one that never reached the database is a 503, not a 401", async () => {
      const e = await via(caido, () => criarEmpresa(`${run}-nunca`));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { erroPublico } = await import("./index");
      expect(erroPublico(e).status).toBe(503);
    });

    test("a read is a 503 whenever it lost the database", async () => {
      const e = await via(caido, () => rota("get-session"));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { erroPublico } = await import("./index");
      expect(erroPublico(e).status).toBe(503);
    });

    test("its own answers pass through", async () => {
      // The slug of the company made in beforeAll: taken.
      expect((await criarEmpresa(run)).status).toBe(400);
      expect((await rota("get-session")).status).toBe(200);
    });
  });

  test("a pool we closed ourselves is quiet; a real drop is logged", async () => {
    const { comDb, db } = await import("@gestor-financeiro/db");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // The Worker's socket reports this when comDb's end() closes it.
      const fechado = new Error("This socket has been closed.");
      const pool = await comDb(url as string, async () => {
        await db.execute(sql`select 1`);
        db.$client.emit("error", new Error("Connection terminated"));
        return db.$client;
      });
      expect(log).toHaveBeenCalledWith("conexão caiu", "Connection terminated");
      log.mockClear();
      pool.emit("error", fechado);
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  test("a database that never answers gives up in about 9 s", async () => {
    const { comDb } = await import("@gestor-financeiro/db");
    // Accepts and never answers the handshake.
    const mudo = net.createServer(() => {});
    await new Promise<void>((r) => mudo.listen(0, "127.0.0.1", r));
    const { port } = mudo.address() as net.AddressInfo;
    const inicio = Date.now();
    try {
      await expect(
        comDb(`postgresql://x:y@127.0.0.1:${port}/x`, () =>
          mod.withTenant(org, async () => {}),
        ),
      ).rejects.toThrow(/timeout/);
      const ms = Date.now() - inicio;
      expect(ms).toBeGreaterThan(8_000);
      expect(ms).toBeLessThan(10_500);
    } finally {
      mudo.close();
    }
  }, 15_000);

  test("a procedure marked repetível runs its handler again", async () => {
    const { orgProcedure } = await import("./index");
    let n = 0;
    const proc = orgProcedure
      .meta({ repetivel: true })
      .handler(async ({ context }) => {
        await context.tx.execute(sql`select 1`);
        if (++n === 1) throw pg("40P01");
        return n;
      });
    expect(
      await mod.call(proc, undefined, { context: await mod.ctx(headers) }),
    ).toBe(2);

    n = 0;
    const semMarca = orgProcedure.handler(async () => {
      if (++n === 1) throw pg("40P01");
      return n;
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      mod.call(semMarca, undefined, { context: await mod.ctx(headers) }),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE", status: 503 });
    expect(n).toBe(1);
  });
});
