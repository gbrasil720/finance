// Integration test: needs a migrated Postgres. BrasilAPI is mocked.
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { loadApp } from "./test-helpers";

const url = process.env.TEST_DATABASE_URL;

/** A BrasilAPI answer, trimmed to what we read, plus some noise. */
const alfa = {
  razao_social: "ALFA COMERCIO LTDA",
  nome_fantasia: "ALFA COMERCIO",
  opcao_pelo_simples: true,
  opcao_pelo_mei: false,
  cnae_fiscal: 4712100,
  cnae_fiscal_descricao:
    "Comércio varejista de mercadorias em geral, com predominância de produtos alimentícios - minimercados, mercearias e armazéns",
  porte: "EMPRESA DE PEQUENO PORTE",
  descricao_tipo_de_logradouro: "RUA",
  logradouro: "DAS VELAS",
  numero: "42",
  bairro: "CENTRO",
  municipio: "SANTOS",
  uf: "SP",
  cep: "11010000",
  codigo_municipio_ibge: 3548500,
  data_inicio_atividade: "2018-03-12",
  descricao_situacao_cadastral: "ATIVA",
  qsa: [{ nome_socio: "ignored" }],
};

describe.skipIf(!url)("empresa", () => {
  let mod: Awaited<ReturnType<typeof loadApp>>;
  let headers: Headers;
  const run = `emp${Date.now()}`;
  const consultar = async (cnpj: string) =>
    mod.call(
      mod.appRouter.empresa.consultarCnpj,
      { cnpj },
      { context: await mod.ctx(headers) },
    );
  const responde = (body: unknown, status = 200) =>
    vi.restoreAllMocks() &&
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    );

  beforeAll(async () => {
    mod = await loadApp(url as string);
    headers = await mod.signUp(`${run}@teste.dev`);
  });
  afterEach(() => vi.restoreAllMocks());

  test("reads name, regime, CNAE, size, address, opening and status", async () => {
    const f = responde(alfa);
    expect(await consultar("11.222.333/0001-81")).toEqual({
      cnpj: "11222333000181",
      razaoSocial: "Alfa Comercio Ltda",
      nomeFantasia: "Alfa Comercio",
      regimeSugerido: "simples",
      porte: "pequeno",
      cnae: "4712-1/00",
      atividade: alfa.cnae_fiscal_descricao,
      endereco: {
        logradouro: "Rua das Velas",
        numero: "42",
        bairro: "Centro",
        municipio: "Santos",
        uf: "SP",
        cep: "11010000",
        codigoMunicipio: "3548500",
      },
      abertura: "2018-03-12",
      situacao: "Ativa",
      socios: [{ nome: "Ignored", qualificacao: null, tipo: "pf" }],
    });
    expect(String(f.mock.calls[0]?.[0])).toBe(
      "https://brasilapi.com.br/api/cnpj/v1/11222333000181",
    );
  });

  test("writes company names in title case, suffixes as registered", async () => {
    for (const [de, para] of [
      [
        "PADARIA DO JOAO E DA MARIA LTDA - ME",
        "Padaria do Joao e da Maria Ltda - ME",
      ],
      ["BETA INDUSTRIA S.A.", "Beta Industria S.A."],
      ["GAMA SERVICOS EIRELI EPP", "Gama Servicos EIRELI EPP"],
      ["DELTA S/A", "Delta S/A"],
    ]) {
      const { dadosCnpj } = await import("./modules/empresa");
      const r = dadosCnpj("", { razao_social: de, nome_fantasia: de });
      expect([r?.razaoSocial, r?.nomeFantasia]).toEqual([para, para]);
    }
  });

  test("caps, drops or nulls whatever comes malformed", async () => {
    responde({
      razao_social: `X${"y".repeat(400)}\u0000|`,
      nome_fantasia: 42,
      opcao_pelo_mei: "sim",
      cnae_fiscal: "abc",
      porte: "MICRO EMPRESA",
      logradouro: "L".repeat(200),
      numero: "12345678901234",
      uf: "XX",
      cep: "123",
      codigo_municipio_ibge: 1234567,
      data_inicio_atividade: "<script>",
      descricao_situacao_cadastral: { x: 1 },
    });
    const r = await consultar("11222333000181");
    expect(r.razaoSocial).toHaveLength(150);
    expect(r.razaoSocial.endsWith("y")).toBe(true);
    expect(r).toMatchObject({
      nomeFantasia: "",
      regimeSugerido: null,
      porte: "micro",
      cnae: null,
      abertura: null,
      situacao: null,
      endereco: {
        numero: "1234567890",
        uf: null,
        cep: null,
        codigoMunicipio: null,
      },
    });
    expect(r.endereco.logradouro).toHaveLength(60);
  });

  test("tells a missing CNPJ from an unavailable lookup", async () => {
    responde({ message: "not found" }, 404);
    await expect(consultar("11222333000181")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    responde({}, 502);
    await expect(consultar("11222333000181")).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
      message: "A BrasilAPI não respondeu à consulta do CNPJ.",
    });
    for (const lixo of [[alfa], "texto", null]) {
      responde(lixo);
      await expect(consultar("11222333000181")).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      });
    }
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("timeout"));
    await expect(consultar("11222333000181")).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
    });
    const f = responde(alfa);
    await expect(consultar("11222333000182")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(f).not.toHaveBeenCalled();
  });

  test("creates the company from the lookup, or with a name only", async () => {
    const criar = (body: Record<string, unknown>) =>
      mod.criarEmpresa({
        headers,
        body: {
          slug: `${run}-${Math.random().toString(36).slice(2)}`,
          ...body,
        } as never,
      });
    responde(alfa);
    const r = await consultar("11222333000181");
    const org = await criar({
      name: r.nomeFantasia,
      cnpj: r.cnpj,
      regimeTributario: r.regimeSugerido,
      uf: r.endereco.uf,
      cep: r.endereco.cep,
      endereco: r.endereco.logradouro,
      numero: r.endereco.numero,
      bairro: r.endereco.bairro,
      codigoMunicipio: r.endereco.codigoMunicipio,
    });
    expect(org).toMatchObject({
      cnpj: "11222333000181",
      regimeTributario: "simples",
      uf: "SP",
      cep: "11010000",
      endereco: "Rua das Velas",
      codigoMunicipio: "3548500",
    });

    // No CNPJ yet: the name is enough.
    const ana = await criar({ name: "Ana Martins" });
    expect(ana).toMatchObject({
      name: "Ana Martins",
      cnpj: null,
      regimeTributario: null,
    });
    await expect(
      criar({ name: "Beta", cnpj: "11222333000182" }),
    ).rejects.toThrow(/CNPJ inválido/);

    // Blank stays allowed until set; once set, it cannot be cleared.
    const editar = (organizationId: string | undefined, data: object) =>
      mod.auth.api.updateOrganization({
        headers,
        body: { organizationId, data } as never,
      });
    await editar(ana?.id, { cnpj: "", regimeTributario: "", uf: "SP" });
    await expect(editar(org?.id, { cnpj: "" })).rejects.toThrow(/CNPJ válido/);
    await expect(editar(org?.id, { regimeTributario: "" })).rejects.toThrow(
      /regime tributário/,
    );
    // Another account has this CNPJ: it takes the certificate first.
    await mod.provar(headers, "11222333000181");
    expect(await editar(ana?.id, { cnpj: "11222333000181" })).toMatchObject({
      cnpj: "11222333000181",
    });
    await expect(editar(ana?.id, { cnpj: null })).rejects.toThrow(
      /CNPJ válido/,
    );
  });
});
