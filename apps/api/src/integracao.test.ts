// Integration test: needs a migrated Postgres.
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("integração (API pública)", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  let api: typeof import("./modules/integracao/api")["apiPublica"];
  const run = `in${Date.now()}`;
  let admin: Headers;
  let orgId: string;
  const call = async <O = unknown>(fn: unknown, input: unknown) =>
    mod.call(fn as never, input as never, {
      context: await mod.ctx(admin),
    }) as Promise<O>;
  const erp = <O = unknown>(fn: unknown, input: unknown, chave: string) =>
    mod.call(fn as never, input as never, {
      context: { autorizacao: `Bearer ${chave}` },
    }) as Promise<O>;
  beforeAll(async () => {
    mod = await loadApp(url as string);
    api = (await import("./modules/integracao/api")).apiPublica;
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

  test("keys, idempotent upserts, sync log and incremental pull", async () => {
    const i = mod.appRouter.integracao;
    const { chave, id } = await call<{ chave: string; id: string }>(
      i.chaves.criar,
      { nome: "ERP" },
    );
    expect(chave).toMatch(/^gf_/);
    await expect(erp(api.empresa, {}, "gf_errada")).rejects.toThrow(
      /Chave de API inválida/,
    );
    expect(await erp(api.empresa, {}, chave)).toMatchObject({ nome: run });

    // The connectors' ids are off limits to a key: no título or cadastro is
    // created, changed or cancelled under them.
    const motivo = (p: Promise<unknown>) =>
      p.then(
        () => "aceito",
        (e) => JSON.stringify((e as { data?: unknown }).data ?? String(e)),
      );
    for (const ext of [
      "bling:cp:1",
      "omie:cr:1",
      "SAP:inv:1",
      "totvs:cp:x",
      "protheus:1",
    ]) {
      const titulo = {
        externoId: ext,
        natureza: "pagar",
        descricao: "x",
        valor: 100,
        vencimento: "2026-12-20",
      };
      expect(await motivo(erp(api.titulo, titulo, chave))).toMatch(
        /reservado aos conectores/,
      );
      expect(
        await motivo(erp(api.cancelar, { externoId: ext }, chave)),
      ).toMatch(/reservado aos conectores/);
      expect(
        await motivo(
          erp(
            api.pessoa,
            { externoId: ext, nome: "x", fornecedor: true },
            chave,
          ),
        ),
      ).toMatch(/reservado aos conectores/);
    }

    const fornecedor = { externoId: "F-1", nome: "Moinho", fornecedor: true };
    const p1 = await erp<{ id: string }>(api.pessoa, fornecedor, chave);
    const p2 = await erp<{ id: string }>(api.pessoa, fornecedor, chave);
    expect(p2.id).toBe(p1.id);

    const t = {
      externoId: "NF-10",
      natureza: "pagar",
      descricao: "Farinha",
      valor: 50_000,
      vencimento: "2026-12-20",
      pessoa: "F-1",
      conta: "3.1",
    };
    await expect(erp(api.titulo, t, chave)).rejects.toThrow(
      /Categoria 3.1 não está no plano de contas/,
    );
    await call(mod.appRouter.cadastros.conta.criar, {
      codigo: "3",
      nome: "Custos",
    });
    await call(mod.appRouter.cadastros.conta.criar, {
      codigo: "3.1",
      nome: "Insumos",
    });
    const criado = await erp<{ id: string; status: string }>(
      api.titulo,
      t,
      chave,
    );
    expect(criado.status).toBe("aberto");
    const editado = await erp<{ id: string; vencimento: string }>(
      api.titulo,
      { ...t, vencimento: "2026-12-27" },
      chave,
    );
    expect(editado).toMatchObject({ id: criado.id, vencimento: "2026-12-27" });
    // Both show up as coming from the public API.
    const lista = await call<{ id: string; fonte: string }[]>(
      mod.appRouter.pagar.listar,
      {},
    );
    expect(lista.find((x) => x.id === criado.id)?.fonte).toBe("api");
    const pessoas = await call<{ id: string; origem: string }[]>(
      mod.appRouter.cadastros.pessoa.listar,
      {},
    );
    expect(pessoas.find((x) => x.id === p1.id)?.origem).toBe("api");
    // Typed in Konto and adopted by CNPJ: keeps its origin.
    const digitada = await call<{ id: string }>(
      mod.appRouter.cadastros.pessoa.criar,
      { nome: "Atacado Digitado", documento: "45723174000110", cliente: true },
    );
    const adotada = await erp<{ id: string }>(
      api.pessoa,
      {
        externoId: "C-9",
        nome: "Atacado Digitado",
        documento: "45723174000110",
        cliente: true,
      },
      chave,
    );
    expect(adotada.id).toBe(digitada.id);
    const lidas = await call<{ id: string; origem: string | null }[]>(
      mod.appRouter.cadastros.pessoa.listar,
      {},
    );
    expect(lidas.find((x) => x.id === digitada.id)?.origem).toBeNull();
    await expect(
      erp(api.titulos, { apos: "2026-01-01T00:00:00.000Z_x" }, chave),
    ).rejects.toThrow();

    // Approval: a resend keeps it, a changed supplier voids it.
    const pg = mod.appRouter.pagar;
    await call(pg.config.definir, { limiteAprovacao: 10_000 });
    const aprovado = { ...t, vencimento: "2026-12-27", valor: 60_000 };
    await erp(api.titulo, aprovado, chave); // over the limit now: needs approval
    await call(pg.aprovar, { ids: [criado.id] });
    await erp(api.titulo, aprovado, chave);
    const { titulo } = await import("@gestor-financeiro/db/schema/pagar");
    const ver = async () =>
      (
        await mod.db
          .select({ aprovadoEm: titulo.aprovadoEm })
          .from(titulo)
          .where(mod.eq(titulo.id, criado.id))
      )[0]?.aprovadoEm;
    expect(await ver()).not.toBeNull();
    await erp(api.pessoa, { ...fornecedor, externoId: "F-2" }, chave);
    await erp(api.titulo, { ...aprovado, pessoa: "F-2" }, chave);
    expect(await ver()).toBeNull();

    // Pull: the título, then the cursor moves past it.
    const pagina = await erp<{
      itens: { externoId: string }[];
      proximo: string;
    }>(api.titulos, {}, chave);
    expect(pagina.itens.map((x) => x.externoId)).toEqual(["NF-10"]);
    expect(
      (
        await erp<{ itens: unknown[] }>(
          api.titulos,
          { apos: pagina.proximo },
          chave,
        )
      ).itens,
    ).toEqual([]);

    // Cancel is idempotent; a cancelled título cannot be edited; it shows up again.
    await erp(api.cancelar, { externoId: "NF-10" }, chave);
    expect(
      await erp(api.cancelar, { externoId: "NF-10" }, chave),
    ).toMatchObject({
      status: "cancelado",
    });
    await expect(erp(api.titulo, t, chave)).rejects.toThrow(/cancelada/);
    const depois = await erp<{ itens: { status: string }[] }>(
      api.titulos,
      { apos: pagina.proximo },
      chave,
    );
    expect(depois.itens.map((x) => x.status)).toEqual(["cancelado"]);

    const erros = await call<{ operacao: string; erro: string }[]>(i.log, {
      apenasErros: true,
    });
    expect(erros.map((e) => e.erro)).toEqual([
      expect.stringMatching(/cancelada/),
      expect.stringMatching(/Categoria 3.1/),
    ]);

    // Read-only company: writes refused, reads still work. Revoked key: out.
    const { organization } = await import("@gestor-financeiro/db/schema/auth");
    await mod.db
      .update(organization)
      .set({ createdAt: new Date(Date.now() - 15 * 86_400_000) })
      .where(mod.eq(organization.id, orgId));
    await expect(erp(api.pessoa, fornecedor, chave)).rejects.toThrow(
      /modo leitura/,
    );
    await erp(api.titulos, {}, chave);
    await call(i.chaves.revogar, { id });
    await expect(erp(api.empresa, {}, chave)).rejects.toThrow(
      /Chave de API inválida/,
    );
  });

  test("the change feed waits for writes still open", async () => {
    const { titulo } = await import("@gestor-financeiro/db/schema/pagar");
    const { withTenant } = await import("@gestor-financeiro/db/tenant");
    const { titulosDesde } = await import("./modules/integracao/api");
    const { sql } = await import("drizzle-orm");
    const antes = `${new Date(Date.now() - 1_000).toISOString()}_00000000-0000-0000-0000-000000000000`;
    const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let soltar = () => {};
    const segura = new Promise<void>((r) => {
      soltar = r;
    });
    // A slow write: stamped now, committed only after the read started.
    const escrita = mod.db.transaction(async (tx) => {
      await tx
        .update(titulo)
        .set({ descricao: sql`descricao` })
        .where(mod.eq(titulo.organizationId, orgId));
      await segura;
    });
    await pausa(100);
    let lido = false;
    const leitura = withTenant(orgId, (tx) =>
      titulosDesde(tx, antes, 100),
    ).then((p) => {
      lido = true;
      return p;
    });
    await pausa(300);
    expect(lido).toBe(false);
    soltar();
    await escrita;
    expect((await leitura).itens.length).toBeGreaterThan(0);
  });
});
