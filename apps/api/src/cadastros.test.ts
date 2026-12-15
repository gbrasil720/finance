// Integration test: needs a migrated Postgres.
// TEST_DATABASE_URL=postgresql://... pnpm vitest run apps/api
import { beforeAll, describe, expect, test } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("cadastros", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  const run = `c${Date.now()}`;
  let a: Headers;
  let b: Headers;
  let leitor: Headers;
  const call = async <I, O>(
    fn: Parameters<typeof mod.call>[0],
    input: I,
    headers: Headers,
  ) => mod.call(fn, input, { context: await mod.ctx(headers) }) as Promise<O>;
  const c = () => mod.appRouter.cadastros;

  beforeAll(async () => {
    mod = await loadApp(url!);
    a = await mod.signUp(`a${run}@teste.dev`);
    b = await mod.signUp(`b${run}@teste.dev`);
    leitor = await mod.signUp(`l${run}@teste.dev`);
    const org = (headers: Headers, slug: string) =>
      mod.auth.api.createOrganization({
        headers,
        body: {
          name: slug,
          slug,
          cnpj: "11222333000181",
          regimeTributario: "simples",
        },
      });
    const orgA = (await org(a, `a-${run}`))!.id;
    await org(b, `b-${run}`);
    const inv = await mod.auth.api.createInvitation({
      headers: a,
      body: {
        email: `l${run}@teste.dev`,
        role: "leitor",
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

  test("pessoa: validates, rejects duplicates, isolates tenants", async () => {
    const pessoa = c().pessoa;
    await expect(
      call(pessoa.criar, { nome: "X", documento: "123", cliente: true }, a),
    ).rejects.toThrow(/CPF ou CNPJ/);
    await expect(call(pessoa.criar, { nome: "X" }, a)).rejects.toThrow(
      /cliente/,
    );

    const criada = await call<unknown, { id: string; documento: string }>(
      pessoa.criar,
      { nome: "Padaria", documento: "11.222.333/0001-81", fornecedor: true },
      a,
    );
    expect(criada.documento).toBe("11222333000181");
    await expect(
      call(
        pessoa.criar,
        { nome: "Dup", documento: "11222333000181", cliente: true },
        a,
      ),
    ).rejects.toThrow(/Já existe/);

    // Same document is fine in another company; lists never cross.
    await call(
      pessoa.criar,
      { nome: "Outra", documento: "11222333000181", cliente: true },
      b,
    );
    const listaA = await call<unknown, { nome: string }[]>(
      pessoa.listar,
      {},
      a,
    );
    expect(listaA.map((p) => p.nome)).toEqual(["Padaria"]);
    const busca = await call<unknown, unknown[]>(
      pessoa.listar,
      { busca: "11.222" },
      a,
    );
    expect(busca).toHaveLength(1);

    await call(pessoa.atualizar, { id: criada.id, dados: { ativo: false } }, a);
    expect(await call(pessoa.listar, {}, a)).toEqual([]);
    // b cannot touch a's row (RLS hides it).
    await expect(
      call(pessoa.atualizar, { id: criada.id, dados: { ativo: true } }, b),
    ).rejects.toThrow(/não encontrado/);
  });

  test("pessoa: alphanumeric CNPJ (IN RFB 2.229/2024)", async () => {
    const pessoa = c().pessoa;
    const criada = await call<unknown, { documento: string }>(
      pessoa.criar,
      { nome: "Alfa Ltda", documento: "12.abc.345/01de-35", fornecedor: true },
      a,
    );
    expect(criada.documento).toBe("12ABC34501DE35");
    await expect(
      call(
        pessoa.criar,
        { nome: "DV errado", documento: "12.ABC.345/01DE-36", cliente: true },
        a,
      ),
    ).rejects.toThrow(/CPF ou CNPJ/);
    await expect(
      call(
        pessoa.criar,
        { nome: "Dup", documento: "12ABC34501DE35", cliente: true },
        a,
      ),
    ).rejects.toThrow(/Já existe/);
    const busca = await call<unknown, { nome: string }[]>(
      pessoa.listar,
      { busca: "12.abc" },
      a,
    );
    expect(busca.map((p) => p.nome)).toEqual(["Alfa Ltda"]);
  });

  test("pessoa: import reports bad and duplicate rows", async () => {
    const r = await call<
      unknown,
      { importadas: number; duplicadas: number; erros: { linha: number }[] }
    >(
      c().pessoa.importar,
      {
        linhas: [
          { nome: "Cliente 1", documento: "529.982.247-25", cliente: true },
          {
            nome: "Cliente 1 de novo",
            documento: "52998224725",
            cliente: true,
          },
          { nome: "", cliente: true },
          { nome: "Sem documento", fornecedor: true, email: "" },
        ],
      },
      a,
    );
    expect(r.importadas).toBe(2);
    expect(r.duplicadas).toBe(1);
    expect(r.erros.map((e) => e.linha)).toEqual([3]);

    // Re-importing rows without CPF/CNPJ does not duplicate them by name.
    const again = await call<
      unknown,
      { importadas: number; duplicadas: number }
    >(
      c().pessoa.importar,
      {
        linhas: [
          { nome: " sem documento ", fornecedor: true },
          { nome: "Novo sem doc", cliente: true },
          { nome: "novo sem doc", cliente: true },
        ],
      },
      a,
    );
    expect(again).toMatchObject({ importadas: 1, duplicadas: 2 });
    // Rows from a spreadsheet say so; one typed in the app has no origem.
    const lista = await call<
      unknown,
      { nome: string; origem: string | null }[]
    >(c().pessoa.listar, {}, a);
    expect(lista.find((p) => p.nome === "Novo sem doc")?.origem).toBe(
      "planilha",
    );
    expect(lista.find((p) => p.nome === "Alfa Ltda")?.origem).toBeNull();
  });

  test("leitor reads but cannot write", async () => {
    expect(await call(c().conta.listar, {}, leitor)).toBeInstanceOf(Array);
    await expect(
      call(c().centroCusto.criar, { nome: "Loja" }, leitor),
    ).rejects.toThrow(/FORBIDDEN|Forbidden/i);
  });

  test("plano de contas: template, hierarchy, order", async () => {
    const conta = c().conta;
    await call(conta.aplicarModelo, { setor: "comercio" }, a);
    await expect(
      call(conta.aplicarModelo, { setor: "servicos" }, a),
    ).rejects.toThrow(/já foi iniciado/);
    const contas = await call<unknown, { codigo: string }[]>(
      conta.listar,
      {},
      a,
    );
    expect(contas[0]?.codigo).toBe("1");
    const codigos = contas.map((x) => x.codigo);
    expect(codigos.indexOf("4.2.05")).toBeLessThan(codigos.indexOf("4.3"));
    expect(codigos).toContain("3.1");

    await expect(
      call(conta.criar, { codigo: "7.1", nome: "Órfã" }, a),
    ).rejects.toThrow(/Crie antes a conta 7/);
    await expect(
      call(conta.criar, { codigo: "4.1.01", nome: "Dup" }, a),
    ).rejects.toThrow(/Já existe/);
    await call(conta.criar, { codigo: "4.2.10", nome: "Seguros" }, a);

    const formas = await call<unknown, { nome: string }[]>(
      c().formaPagamento.listar,
      {},
      a,
    );
    expect(formas.map((f) => f.nome)).toContain("Pix");
  });

  test("centro de custo: unique name per company, audited", async () => {
    await call(c().centroCusto.criar, { nome: "Matriz" }, a);
    await expect(
      call(c().centroCusto.criar, { nome: "Matriz" }, a),
    ).rejects.toThrow(/Já existe/);
    const log = await call<unknown, { entity: string }[]>(
      mod.appRouter.empresa.auditoria,
      {},
      a,
    );
    expect(log.some((r) => r.entity === "centro-custo")).toBe(true);
  });
});
