// ERP adapters against fixtures shaped like each vendor's documented
// answers. No network: `http` is a fake that records what was sent.
import { describe, expect, test } from "vitest";
import {
  bling,
  blingAutorizacao,
  blingToken,
} from "./modules/integracao/erp/bling";
import { omie } from "./modules/integracao/erp/omie";
import { sap } from "./modules/integracao/erp/sap";
import {
  chave,
  codigoBaixa,
  ErroErp,
  type Http,
  ler,
  MAX_PAGINAS,
  paginar,
} from "./modules/integracao/erp/tipos";
import { totvs } from "./modules/integracao/erp/totvs";
import type { Resposta } from "./modules/integracao/webhooks";
import { nfeDeTeste } from "./nfe-fixture";

type Pedido = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
};

/** Answers by the first rule whose test matches; records every request. */
function falso(
  regras: [(p: Pedido) => boolean, Partial<Resposta> & { json?: unknown }][],
) {
  const pedidos: Pedido[] = [];
  const http: Http = async (url, init = {}) => {
    const p = {
      url,
      method: init.method ?? "GET",
      headers: init.headers ?? {},
      body: init.body,
    };
    pedidos.push(p);
    const r = regras.find(([t]) => t(p))?.[1];
    if (!r) throw new Error(`sem fixture para ${p.method} ${url}`);
    return {
      status: r.status ?? 200,
      texto: r.texto ?? JSON.stringify(r.json ?? {}),
      cookies: r.cookies ?? [],
    };
  };
  return { http, pedidos };
}

const corpo = (p: Pedido) => JSON.parse(p.body ?? "{}");

describe("Omie", () => {
  const cred = { appKey: "1234567890", appSecret: "segredo" };
  const call = (nome: string) => (p: Pedido) => corpo(p).call === nome;
  const fixture = falso([
    [
      call("ListarClientes"),
      {
        json: {
          pagina: 1,
          total_de_paginas: 1,
          registros: 3,
          total_de_registros: 3,
          clientes_cadastro: [
            {
              codigo_cliente_omie: 101,
              razao_social: "Moinho Dois Irmãos Ltda",
              cnpj_cpf: "11.222.333/0001-81",
              email: "fin@moinho.com.br",
              telefone1_ddd: "11",
              telefone1_numero: "4000-1000",
              inativo: "N",
              tags: [{ tag: "Fornecedor" }],
            },
            {
              codigo_cliente_omie: 102,
              razao_social: "Café Central",
              cnpj_cpf: "",
              inativo: "N",
              tags: [],
            },
            { codigo_cliente_omie: 103, razao_social: "Antigo", inativo: "S" },
          ],
        },
      },
    ],
    [
      call("ListarContasPagar"),
      {
        json: {
          pagina: 1,
          total_de_paginas: 1,
          conta_pagar_cadastro: [
            {
              codigo_lancamento_omie: 9001,
              codigo_cliente_fornecedor: 101,
              data_vencimento: "20/12/2026",
              data_emissao: "01/12/2026",
              valor_documento: 1530.45,
              numero_documento: "NF 555",
              status_titulo: "A VENCER",
            },
            {
              codigo_lancamento_omie: 9002,
              codigo_cliente_fornecedor: 101,
              data_vencimento: "10/11/2026",
              valor_documento: 10,
              status_titulo: "PAGO",
            },
          ],
        },
      },
    ],
    [
      call("ListarContasReceber"),
      {
        status: 500,
        json: {
          faultstring: "ERROR: Não existem registros para a página [1]!",
          faultcode: "SOAP-ENV:Client-5113",
        },
      },
    ],
    [
      call("LancarPagamento"),
      {
        json: {
          codigo_lancamento: 9001,
          codigo_baixa: 1,
          codigo_status: "0",
          descricao_status: "Pagamento lançado com sucesso!",
        },
      },
    ],
    [
      call("CancelarPagamento"),
      {
        json: {
          codigo_baixa: 1,
          codigo_status: "0",
          descricao_status: "Pagamento cancelado com sucesso!",
        },
      },
    ],
  ]);

  test("imports clientes/fornecedores and contas, skipping inactive", async () => {
    const r = await omie(cred, fixture.http).importar();
    expect(r.pessoas).toEqual([
      {
        externoId: "omie:101",
        nome: "Moinho Dois Irmãos Ltda",
        documento: "11.222.333/0001-81",
        email: "fin@moinho.com.br",
        telefone: "11 4000-1000",
        cliente: false,
        fornecedor: true,
      },
      expect.objectContaining({ externoId: "omie:102", documento: undefined }),
    ]);
    expect(r.titulos).toEqual([
      {
        externoId: "omie:cp:9001",
        natureza: "pagar",
        descricao: "Conta a pagar Omie NF 555",
        valor: 153_045,
        vencimento: "2026-12-20",
        competencia: "2026-12-01",
        pessoa: "omie:101",
        documento: "NF 555",
        situacao: "aberto",
      },
      expect.objectContaining({ externoId: "omie:cp:9002", situacao: "pago" }),
    ]);
    // Keys travel in the body of every call, per Omie's API.
    expect(corpo(fixture.pedidos[0] as Pedido)).toMatchObject({
      call: "ListarClientes",
      app_key: "1234567890",
      app_secret: "segredo",
      param: [{ pagina: 1, registros_por_pagina: 100 }],
    });
    // Observations come only with exibir_obs; newest changes first, so a
    // cut at MAX_PAGINAS drops old history.
    const contas = fixture.pedidos.find(
      (p) => corpo(p).call === "ListarContasPagar",
    ) as Pedido;
    expect(corpo(contas).param[0]).toMatchObject({
      exibir_obs: "S",
      ordenar_por: "DATA_ALTERACAO",
      ordem_descrescente: "S",
    });
    expect(r.truncados).toEqual([]);
  });

  test("baixa carries a 20-character integration code, undone by it", async () => {
    const codigo = codigoBaixa("0b9a7c52-3f6e-4d1a-9a55-2c1f0e8d7b64");
    // codigo_baixa_integracao is string(20) in Omie's doc.
    expect(codigo).toMatch(/^K[0-9a-f]{19}$/);
    expect(codigoBaixa("0b9a7c52-3f6e-4d1a-9a55-2c1f0e8d7b64")).toBe(codigo);
    const a = omie(cred, fixture.http);
    const r = await a.baixar?.({
      codigo,
      externoId: "omie:cp:9001",
      natureza: "pagar",
      valor: 153_045,
      data: "2026-12-18",
    });
    expect(r).toEqual({ baixaId: "1" });
    const p = fixture.pedidos.at(-1) as Pedido;
    expect(p.url).toBe("https://app.omie.com.br/api/v1/financas/contapagar/");
    expect(corpo(p).param[0]).toEqual({
      codigo_lancamento: 9001,
      codigo_baixa_integracao: codigo,
      valor: 1530.45,
      data: "18/12/2026",
      observacao: "Baixa registrada no Konto",
    });
    await a.estornar?.({
      codigo,
      externoId: "omie:cp:9001",
      natureza: "pagar",
      valor: 153_045,
      data: "2026-12-18",
      baixaId: "1",
    });
    expect(corpo(fixture.pedidos.at(-1) as Pedido)).toMatchObject({
      call: "CancelarPagamento",
      param: [{ codigo_baixa_integracao: codigo }],
    });
    expect(a.idempotente).toBe(true);
  });

  test("a list longer than MAX_PAGINAS is cut and reported", async () => {
    const sem = falso([
      [
        call("ListarClientes"),
        {
          json: {
            pagina: 1,
            total_de_paginas: 999,
            clientes_cadastro: [
              { codigo_cliente_omie: 1, razao_social: "A", inativo: "N" },
            ],
          },
        },
      ],
      [() => true, { json: { pagina: 1, total_de_paginas: 1 } }],
    ]);
    const r = await omie(cred, sem.http).importar();
    expect(
      sem.pedidos.filter((p) => corpo(p).call === "ListarClientes"),
    ).toHaveLength(MAX_PAGINAS);
    expect(r.truncados).toEqual(["clientes e fornecedores"]);
  });

  test("bad keys and rate limit become clear messages", async () => {
    const chave = falso([
      [
        () => true,
        {
          status: 500,
          json: {
            faultstring:
              "ERROR: A chave de acesso não está preenchida ou não é válida!",
          },
        },
      ],
    ]);
    await expect(omie(cred, chave.http).testar()).rejects.toThrow(/App Key/);
    const limite = falso([
      [
        () => true,
        { status: 500, json: { faultstring: "Consumo redundante detectado" } },
      ],
    ]);
    await expect(omie(cred, limite.http).testar()).rejects.toThrow(/limitou/);
  });

  test("Omie's fault is a refusal; a bare gateway 5xx is uncertain", async () => {
    const baixa = {
      codigo: "K0000000000000000001",
      externoId: "omie:cp:9001",
      valor: 100,
      data: "2026-12-18",
    };
    const recusa = falso([
      [
        () => true,
        { status: 500, json: { faultstring: "ERROR: Data inválida" } },
      ],
    ]);
    const e1 = await omie(cred, recusa.http)
      .baixar?.({ ...baixa, natureza: "pagar" })
      .catch((e) => e);
    expect(e1).toBeInstanceOf(ErroErp);
    expect(e1.incerto).toBe(false);
    const gw = falso([[() => true, { status: 504, texto: "<html>timeout" }]]);
    const e2 = await omie(cred, gw.http)
      .baixar?.({ ...baixa, natureza: "pagar" })
      .catch((e) => e);
    expect(e2.incerto).toBe(true);
  });
});

test("ler: 5xx and 408 do not prove a refusal; 4xx does", () => {
  const erro = (status: number) => {
    try {
      ler({ status, texto: "{}", cookies: [] }, "ERP");
    } catch (e) {
      return e as ErroErp;
    }
  };
  for (const s of [500, 502, 503, 504, 408])
    expect(erro(s)?.incerto).toBe(true);
  for (const s of [400, 401, 404, 422, 429])
    expect(erro(s)?.incerto).toBe(false);
  // A 200 that cannot be read may hide a payment that went through.
  let lido: ErroErp | undefined;
  try {
    ler({ status: 200, texto: "<html>ok</html>", cookies: [] }, "ERP");
  } catch (e) {
    lido = e as ErroErp;
  }
  expect(lido?.incerto).toBe(true);
});

test("a 2xx with nothing in it confirms no payment, reversal or absence", async () => {
  const incerto = async (p: Promise<unknown> | undefined) => {
    const e = await Promise.resolve(p).then(
      () => null,
      (x) => x,
    );
    expect(e).toBeInstanceOf(ErroErp);
    expect(e.incerto).toBe(true);
  };
  const baixa = {
    codigo: "K0000000000000000001",
    natureza: "pagar" as const,
    valor: 100,
    data: "2026-12-18",
  };
  // Omie: only codigo_status "0" confirms; empty body and {} do not.
  for (const r of [{ texto: "" }, { json: {} }]) {
    const o = omie(
      { appKey: "1", appSecret: "s" },
      falso([[() => true, r]]).http,
    );
    await incerto(o.baixar?.({ ...baixa, externoId: "omie:cp:9" }));
    await incerto(
      o.estornar?.({ ...baixa, externoId: "omie:cp:9", baixaId: null }),
    );
  }
  // Bling: {} to a payment, to the conta lookup or to a borderô lookup.
  const credBling = {
    clientId: "c",
    clientSecret: "s",
    accessToken: "t",
    refreshToken: "r",
    expiraEm: Date.now() + 3_600_000,
  };
  const b = { ...baixa, externoId: "bling:cp:7" };
  const vazio = bling(
    credBling,
    falso([[() => true, { json: {} }]]).http,
    async () => {},
    0,
  );
  await incerto(vazio.baixar?.(b));
  await incerto(vazio.procurar?.(b));
  await incerto(vazio.estornar?.({ ...b, baixaId: "5" }));
  const semBordero = bling(
    credBling,
    falso([
      [
        (p) => p.url.endsWith("/contas/pagar/7"),
        { json: { data: { borderos: [5] } } },
      ],
      [() => true, { json: {} }],
    ]).http,
    async () => {},
    0,
  );
  await incerto(semBordero.procurar?.(b));
  // An explicit empty list is still "not there".
  const nenhum = bling(
    credBling,
    falso([[() => true, { json: { data: { id: 7, borderos: [] } } }]]).http,
    async () => {},
    0,
  );
  expect(await nenhum.procurar?.(b)).toBeNull();
  // SAP: {} to a payment or to the lookup; an empty list is "not there".
  const credSap = {
    url: "https://sap.cliente.com.br/b1s/v1",
    companyDb: "DB",
    usuario: "u",
    senha: "s",
    contaBaixa: "1.1",
  };
  const s = (json: unknown) =>
    sap(
      credSap,
      falso([
        [(p) => p.url.endsWith("/Login"), { json: { SessionId: "x" } }],
        [
          (p) => p.url.includes("/PurchaseInvoices(3)"),
          { json: { CardCode: "F" } },
        ],
        [() => true, { json }],
      ]).http,
    );
  const bs = { ...baixa, externoId: "sap:pinv:3" };
  await incerto(s({}).baixar?.(bs));
  await incerto(s({}).procurar?.(bs));
  expect(await s({ value: [] }).procurar?.(bs)).toBeNull();
});

describe("Bling", () => {
  const cred = {
    clientId: "cid",
    clientSecret: "csec",
    portadorId: "77",
    accessToken: "velho",
    refreshToken: "r1",
    expiraEm: Date.now() + 3_600_000,
  };

  test("authorization URL carries client_id and state", () => {
    const u = new URL(blingAutorizacao("cid", "abc"));
    expect(u.origin + u.pathname).toBe(
      "https://www.bling.com.br/Api/v3/oauth/authorize",
    );
    expect(Object.fromEntries(u.searchParams)).toEqual({
      response_type: "code",
      client_id: "cid",
      state: "abc",
    });
  });

  test("a token answer without tokens is refused", async () => {
    const troca = (json: unknown) =>
      blingToken(cred, falso([[() => true, { json }]]).http, {
        grant_type: "authorization_code",
        code: "c",
      });
    for (const json of [
      {},
      { access_token: "a" },
      { access_token: "a", refresh_token: "" },
      { access_token: "a", refresh_token: "r", expires_in: "6h" },
    ])
      await expect(troca(json)).rejects.toThrow(/não devolveu os tokens/);
    await expect(
      troca({ access_token: "a", refresh_token: "r", expires_in: 60 }),
    ).resolves.toMatchObject({ accessToken: "a", refreshToken: "r" });
  });

  test("refreshes on 401, persists the new tokens, pages and maps", async () => {
    const salvos: unknown[] = [];
    const f = falso([
      [
        (p) => p.url.endsWith("/oauth/token"),
        {
          json: {
            access_token: "novo",
            expires_in: 21600,
            token_type: "Bearer",
            refresh_token: "r2",
          },
        },
      ],
      [
        (p) => p.headers.Authorization === "Bearer velho",
        { status: 401, json: {} },
      ],
      [
        (p) => p.url.includes("/contatos"),
        {
          json: {
            data: [
              {
                id: 5,
                nome: "Padaria Sol",
                numeroDocumento: "",
                situacao: "A",
              },
              {
                id: 6,
                nome: "Moinho",
                numeroDocumento: "11222333000181",
                situacao: "S",
              },
              { id: 7, nome: "Excluído", situacao: "E" },
              { id: 8, nome: "Inativo", situacao: "I" },
            ],
          },
        },
      ],
      [
        (p) => p.url.includes("/contas/pagar?"),
        {
          json: {
            data: [
              // Shape seen on the live API: contato and formaPagamento come
              // along even though the OpenAPI lists neither.
              {
                id: 70,
                situacao: 1,
                vencimento: "2026-12-30",
                valor: 99.9,
                contato: { id: 6 },
                formaPagamento: { id: 0 },
              },
              { id: 71, situacao: 5, vencimento: "2026-12-01", valor: 5 },
            ],
          },
        },
      ],
      [
        (p) => p.url.includes("/contas/receber?"),
        {
          json: {
            data: [
              {
                id: 80,
                situacao: 2,
                vencimento: "2026-12-05",
                valor: 50,
                dataEmissao: "2026-11-20",
                idTransacao: "",
                linkQRCodePix: "",
                linkBoleto: "",
              },
              { id: 81, situacao: 6, vencimento: "2026-12-07", valor: 10 },
              { id: 82, situacao: 4, vencimento: "2026-12-07", valor: 10 },
            ],
          },
        },
      ],
      [
        (p) => p.url.includes("/baixar"),
        { json: { data: { bordero: { id: 444 } } } },
      ],
    ]);
    const a = bling(
      cred,
      f.http,
      async (c) => {
        salvos.push(c);
      },
      0,
    );
    const r = await a.importar();
    expect(salvos).toEqual([
      expect.objectContaining({ accessToken: "novo", refreshToken: "r2" }),
    ]);
    const token = f.pedidos.find((p) =>
      p.url.endsWith("/oauth/token"),
    ) as Pedido;
    expect(token.headers.Authorization).toBe(
      `Basic ${Buffer.from("cid:csec").toString("base64")}`,
    );
    expect(token.body).toBe("grant_type=refresh_token&refresh_token=r1");
    // Active and "sem movimentação" contacts; excluded and inactive are not.
    expect(r.pessoas.map((p) => p.externoId)).toEqual(["bling:5", "bling:6"]);
    const urls = f.pedidos.map((p) => p.url);
    expect(urls).toContain(
      "https://api.bling.com.br/Api/v3/contatos?criterio=1&pagina=1&limite=100",
    );
    // Two windows of at most one year (Bling refuses longer periods).
    const receber = urls
      .filter((u) => u.includes("/contas/receber?"))
      .map((u) => new URL(u).searchParams);
    expect(receber).toHaveLength(2);
    for (const q of receber) {
      expect(q.get("tipoFiltroData")).toBe("V");
      const dias =
        (Date.parse(q.get("dataFinal") ?? "") -
          Date.parse(q.get("dataInicial") ?? "")) /
        86_400_000;
      expect(dias).toBeLessThanOrEqual(365);
    }
    const pagar = urls.filter((u) => u.includes("/contas/pagar?"));
    expect(
      new URL(pagar[0] as string).searchParams.get("dataVencimentoInicial"),
    ).toBeTruthy();
    // Each window returns the same fixture; the sync dedupes by externoId.
    expect(r.titulos.slice(0, 2)).toEqual([
      {
        externoId: "bling:cp:70",
        natureza: "pagar",
        descricao: "Conta a pagar Bling 70",
        descricaoProvisoria: true,
        valor: 9990,
        vencimento: "2026-12-30",
        competencia: undefined,
        pessoa: "bling:6",
        situacao: "aberto",
      },
      expect.objectContaining({
        externoId: "bling:cp:71",
        situacao: "cancelado",
      }),
    ]);
    expect(
      r.titulos.filter((t) => t.natureza === "receber").slice(0, 3),
    ).toEqual([
      expect.objectContaining({
        externoId: "bling:cr:80",
        situacao: "pago",
        competencia: "2026-11-20",
      }),
      // 6 devolvido parcial: still open for the full amount.
      expect.objectContaining({ externoId: "bling:cr:81", situacao: "aberto" }),
      // 4 devolvido: gone.
      expect.objectContaining({
        externoId: "bling:cr:82",
        situacao: "cancelado",
      }),
    ]);

    const baixa = await a.baixar?.({
      codigo: "K0123456789abcdef012",
      externoId: "bling:cp:70",
      natureza: "pagar",
      valor: 9990,
      data: "2026-12-06",
    });
    expect(baixa).toEqual({ baixaId: "444" });
    const b = f.pedidos.at(-1) as Pedido;
    expect(b.url).toBe(
      "https://api.bling.com.br/Api/v3/contas/pagar/70/baixar",
    );
    // valorRecebido is the gross amount for pagar too (Bling's /baixar body).
    expect(corpo(b)).toEqual({
      data: "2026-12-06",
      usarDataVencimento: false,
      portador: { id: 77 },
      historico: "Baixa registrada no Konto (K0123456789abcdef012)",
      valorRecebido: 99.9,
    });
  });

  test("no portador still settles; procurar and estornar by borderô", async () => {
    const f = falso([
      [
        (p) => p.url.endsWith("/contas/receber/80/baixar"),
        { json: { data: { bordero: { id: 555 } } } },
      ],
      [
        (p) => p.url.endsWith("/contas/receber/80"),
        // Live shape of a paid conta: its borderôs are listed.
        {
          json: {
            data: { id: 80, situacao: 2, saldo: 0, borderos: [556, 555] },
          },
        },
      ],
      [
        (p) => p.url.endsWith("/contas/receber/81"),
        { json: { data: { id: 81, situacao: 1, saldo: 10, borderos: [] } } },
      ],
      [
        (p) => p.method === "DELETE" && p.url.endsWith("/borderos/555"),
        { status: 204, texto: "" },
      ],
      [
        (p) => p.url.endsWith("/contas/receber/82"),
        // Ours, then one made by hand in Bling.
        {
          json: {
            data: { id: 82, situacao: 2, saldo: 0, borderos: [601, 602] },
          },
        },
      ],
      [
        (p) =>
          p.url.endsWith("/borderos/555") || p.url.endsWith("/borderos/601"),
        {
          json: {
            data: {
              historico: "Baixa registrada no Konto (K0123456789abcdef012)",
            },
          },
        },
      ],
      [
        (p) => p.method !== "DELETE" && /\/borderos\/(556|602)$/.test(p.url),
        { json: { data: { historico: "Pago no caixa" } } },
      ],
      [
        (p) => p.method === "DELETE",
        {
          status: 403,
          json: {
            error: { type: "insufficient_scope" },
            error_description:
              "The request requires higher privileges than provided by the access token",
          },
        },
      ],
    ]);
    const a = bling(
      { ...cred, portadorId: undefined },
      f.http,
      async () => {},
      0,
    );
    const b = {
      codigo: "K0123456789abcdef012",
      externoId: "bling:cr:80",
      natureza: "receber" as const,
      valor: 1000,
      data: "2026-12-14",
    };
    expect(await a.baixar?.(b)).toEqual({ baixaId: "555" });
    expect(corpo(f.pedidos.at(-1) as Pedido)).not.toHaveProperty("portador");
    expect(await a.procurar?.(b)).toBe("555");
    expect(await a.procurar?.({ ...b, externoId: "bling:cr:81" })).toBeNull();
    // The borderô with the Konto code, not the last one.
    expect(await a.procurar?.({ ...b, externoId: "bling:cr:82" })).toBe("601");
    expect(
      await a.procurar?.({
        ...b,
        codigo: "Koutro0000000000000",
        externoId: "bling:cr:82",
      }),
    ).toBeNull();
    await a.estornar?.({ ...b, baixaId: "555" });
    expect(f.pedidos.at(-1)).toMatchObject({
      method: "DELETE",
      url: "https://api.bling.com.br/Api/v3/borderos/555",
    });
    // Without the Borderôs scope the reversal says what to do.
    await expect(a.estornar?.({ ...b, baixaId: "556" })).rejects.toThrow(
      /permissão Borderôs/,
    );
    // Without the Borderôs scope nothing is guessed: the lookup fails.
    const semEscopo = bling(
      cred,
      falso([
        [
          (p) => p.url.endsWith("/contas/receber/82"),
          { json: { data: { situacao: 2, borderos: [601, 602] } } },
        ],
        [
          (p) => p.url.includes("/borderos/"),
          { status: 403, json: { error: { type: "insufficient_scope" } } },
        ],
      ]).http,
      async () => {},
      0,
    );
    await expect(
      semEscopo.procurar?.({ ...b, externoId: "bling:cr:82" }),
    ).rejects.toThrow(/HTTP 403/);
    // Undone by hand in Bling (no longer on the conta): nothing to delete.
    const antes = f.pedidos.length;
    await a.estornar?.({ ...b, baixaId: "999" });
    expect(f.pedidos.slice(antes).map((p) => p.method)).toEqual(["GET"]);
    // Sent without a borderô id and not found by its code: not taken as
    // reversed, the reversal asks for a check.
    await expect(
      a.estornar?.({ ...b, externoId: "bling:cr:81", baixaId: null }),
    ).rejects.toThrow(/Não achei esta baixa no Bling/);
  });

  test("validation errors show Bling's field messages; 429 is clear", async () => {
    const v = falso([
      [
        () => true,
        {
          status: 400,
          json: {
            error: {
              type: "VALIDATION_ERROR",
              message: "Não foi possível baixar a conta a receber",
              description:
                "A conta a receber não pode ser baixada, pois ocorreram problemas em sua baixa.",
              fields: [
                { code: 2, msg: "Esta conta já foi baixada.", element: null },
              ],
            },
          },
        },
      ],
    ]);
    await expect(
      bling(cred, v.http, async () => {}, 0).baixar?.({
        codigo: "K0123456789abcdef012",
        externoId: "bling:cr:80",
        natureza: "receber",
        valor: 1000,
        data: "2026-12-14",
      }),
    ).rejects.toThrow(/Esta conta já foi baixada/);
    const f = falso([
      [
        () => true,
        { status: 429, json: { error: { type: "TOO_MANY_REQUESTS" } } },
      ],
    ]);
    await expect(
      bling(cred, f.http, async () => {}, 0).testar(),
    ).rejects.toThrow(/Limite de requisições do Bling/);
  });
});

describe("TOTVS Protheus", () => {
  const cred = {
    url: "https://erp.cliente.com.br/rest/",
    usuario: "konto",
    senha: "s",
  };
  const tabela = (alias: string) => (p: Pedido) =>
    p.url.includes(`/api/gfin/v1/Tables/${alias}?`);
  const f = falso([
    [
      tabela("SA1"),
      {
        json: {
          items: [
            {
              A1_COD: "000001",
              A1_LOJA: "01",
              A1_NOME: "MERCADO BOM PRECO",
              A1_CGC: "11222333000181",
              A1_MSBLQL: "2",
            },
          ],
          hasnext: false,
        },
      },
    ],
    [
      tabela("SA2"),
      {
        json: {
          items: [
            // Same CNPJ as the client: merged into one cadastro by the sync.
            {
              a2_cod: "F00001",
              a2_loja: "01",
              a2_nome: "MERCADO BOM PRECO",
              a2_cgc: "11222333000181",
            },
          ],
          hasNext: false,
        },
      },
    ],
    [
      tabela("SE1"),
      {
        json: {
          items: [
            {
              E1_FILIAL: "01",
              E1_PREFIXO: "NF ",
              E1_NUM: "000123",
              E1_PARCELA: "A",
              E1_TIPO: "NF ",
              E1_CLIENTE: "000001",
              E1_LOJA: "01",
              E1_VENCREA: "20261215",
              E1_EMISSAO: "20261201",
              E1_VALOR: 2500.5,
              E1_SALDO: 2500.5,
            },
            {
              E1_FILIAL: "01",
              E1_PREFIXO: "RA ",
              E1_NUM: "000124",
              E1_TIPO: "RA ",
              E1_VALOR: 100,
              E1_SALDO: 100,
            },
          ],
          hasNext: false,
        },
      },
    ],
    [
      tabela("SE2"),
      {
        json: {
          items: [
            {
              E2_FILIAL: "01",
              E2_PREFIXO: "CMP",
              E2_NUM: "000777",
              E2_PARCELA: "",
              E2_TIPO: "NF",
              E2_FORNECE: "F00001",
              E2_LOJA: "01",
              E2_VENCREA: "20261220",
              E2_VALOR: 800,
              E2_SALDO: 0,
            },
          ],
          hasNext: false,
        },
      },
    ],
  ]);

  test("reads SA1/SA2/SE1/SE2 with Basic auth and skips advances", async () => {
    const r = await totvs(cred, f.http).importar();
    expect(f.pedidos[0]?.url).toBe(
      "https://erp.cliente.com.br/rest/api/gfin/v1/Tables/SA1?page=1&pagesize=100&allfields=true",
    );
    // Only títulos with a balance: paid history is never paged through.
    const se1 = new URL(
      f.pedidos.find((p) => p.url.includes("/SE1?"))?.url as string,
    ).searchParams;
    expect(se1.get("filter")).toBe("E1_SALDO gt 0");
    expect(
      new URL(
        f.pedidos.find((p) => p.url.includes("/SE2?"))?.url as string,
      ).searchParams.get("filter"),
    ).toBe("E2_SALDO gt 0");
    expect(r.truncados).toEqual([]);
    expect(f.pedidos[0]?.headers.Authorization).toBe(
      `Basic ${Buffer.from("konto:s").toString("base64")}`,
    );
    expect(r.pessoas.map((p) => p.externoId)).toEqual([
      "totvs:c:000001-01",
      "totvs:f:F00001-01",
    ]);
    expect(r.titulos).toEqual([
      expect.objectContaining({
        // SE2 carries supplier and store: two suppliers may bill the same number.
        externoId: "totvs:cp:01-CMP-000777--NF-F00001-01",
        situacao: "pago",
        pessoa: "totvs:f:F00001-01",
      }),
      expect.objectContaining({
        externoId: "totvs:cr:01-NF-000123-A-NF",
        valor: 250_050,
        vencimento: "2026-12-15",
        pessoa: "totvs:c:000001-01",
        situacao: "aberto",
      }),
    ]);
  });

  test("follows hasnext across pages", async () => {
    const g = falso([
      [
        (p) => p.url.includes("/SA1?page=1&"),
        {
          json: {
            items: [{ A1_COD: "1", A1_LOJA: "01", A1_NOME: "A" }],
            hasnext: true,
          },
        },
      ],
      [
        (p) => p.url.includes("/SA1?page=2&"),
        {
          json: {
            items: [{ A1_COD: "2", A1_LOJA: "01", A1_NOME: "B" }],
            hasnext: false,
          },
        },
      ],
      [() => true, { json: { items: [], hasnext: false } }],
    ]);
    const r = await totvs(cred, g.http).importar();
    expect(r.pessoas.map((p) => p.externoId)).toEqual([
      "totvs:c:1-01",
      "totvs:c:2-01",
    ]);
  });

  test("no baixas; refused login is clear", async () => {
    const a = totvs(
      cred,
      falso([[() => true, { status: 401, texto: "" }]]).http,
    );
    expect(a.baixar).toBeUndefined();
    await expect(a.testar()).rejects.toThrow(/recusou as credenciais/);
  });
});

describe("SAP Business One", () => {
  const cred = {
    url: "https://sap.cliente.com.br:50000/b1s/v1",
    companyDb: "SBO_PADARIA",
    usuario: "manager",
    senha: "s",
    contaBaixa: "1.1.2.01",
  };
  let logins = 0;
  const f = falso([
    [
      (p) => p.url.endsWith("/Login"),
      {
        json: {
          SessionId: `sess-${++logins}`,
          Version: "1000190",
          SessionTimeout: 30,
        },
        cookies: [
          "B1SESSION=sess; path=/b1s/v1; Secure",
          "ROUTEID=.node1; path=/b1s",
        ],
      },
    ],
    [
      (p) => p.url.includes("/BusinessPartners?$select"),
      {
        json: {
          value: [
            {
              CardCode: "C001",
              CardName: "Hotel Mar",
              CardType: "cCustomer",
              FederalTaxID: "11222333000181",
            },
          ],
          "odata.nextLink": "BusinessPartners?$skip=1",
        },
      },
    ],
    [
      (p) => p.url.endsWith("/BusinessPartners?$skip=1"),
      {
        json: {
          value: [
            {
              CardCode: "F001",
              CardName: "Laticínios Serra",
              CardType: "cSupplier",
            },
          ],
        },
      },
    ],
    [
      (p) => p.url.includes("/Invoices?"),
      {
        json: {
          value: [
            {
              DocEntry: 15,
              DocNum: 1015,
              CardCode: "C001",
              DocDate: "2026-12-01",
              DocDueDate: "2026-12-31",
              DocTotal: 1200.1,
            },
          ],
        },
      },
    ],
    [(p) => p.url.includes("/PurchaseInvoices?"), { json: { value: [] } }],
    [(p) => p.url.includes("/Invoices(15)"), { json: { CardCode: "C001" } }],
    [
      (p) => p.url.endsWith("/IncomingPayments"),
      { status: 201, json: { DocEntry: 1 } },
    ],
    [
      (p) => p.url.includes("/IncomingPayments?$select=DocEntry"),
      { json: { value: [{ DocEntry: 1 }] } },
    ],
    [
      (p) => p.url.endsWith("/IncomingPayments(1)/Cancel"),
      { status: 204, texto: "" },
    ],
  ]);

  test("logs in, follows nextLink and maps documents", async () => {
    const a = sap(cred, f.http);
    const r = await a.importar();
    expect(corpo(f.pedidos[0] as Pedido)).toEqual({
      CompanyDB: "SBO_PADARIA",
      UserName: "manager",
      Password: "s",
    });
    expect(f.pedidos[1]?.headers.Cookie).toBe(
      "B1SESSION=sess-1; ROUTEID=.node1",
    );
    expect(r.pessoas).toEqual([
      expect.objectContaining({
        externoId: "sap:C001",
        cliente: true,
        fornecedor: false,
      }),
      expect.objectContaining({
        externoId: "sap:F001",
        cliente: false,
        fornecedor: true,
      }),
    ]);
    expect(r.titulos).toEqual([
      expect.objectContaining({
        externoId: "sap:inv:15",
        natureza: "receber",
        valor: 120_010,
        vencimento: "2026-12-31",
        pessoa: "sap:C001",
      }),
    ]);

    const b = {
      codigo: "K0123456789abcdef012",
      externoId: "sap:inv:15",
      natureza: "receber" as const,
      valor: 120_010,
      data: "2027-01-02",
    };
    expect(await a.baixar?.(b)).toEqual({ baixaId: "1" });
    expect(corpo(f.pedidos.at(-1) as Pedido)).toEqual({
      CardCode: "C001",
      DocDate: "2027-01-02",
      TransferAccount: "1.1.2.01",
      TransferDate: "2027-01-02",
      TransferSum: 1200.1,
      Remarks: "Konto K0123456789abcdef012",
      PaymentInvoices: [
        { DocEntry: 15, SumApplied: 1200.1, InvoiceType: "it_Invoice" },
      ],
    });

    // A send without answer is found by its code in Remarks.
    expect(await a.procurar?.(b)).toBe("1");
    expect(decodeURIComponent(f.pedidos.at(-1)?.url as string)).toContain(
      "IncomingPayments?$select=DocEntry&$filter=Remarks eq 'Konto K0123456789abcdef012' and Cancelled eq 'tNO'",
    );
    // Reversal without a known DocEntry finds it first, then cancels.
    await a.estornar?.({ ...b, baixaId: null });
    expect(f.pedidos.at(-1)).toMatchObject({
      method: "POST",
      url: "https://sap.cliente.com.br:50000/b1s/v1/IncomingPayments(1)/Cancel",
    });
  });

  test("refused login names the fields to check", async () => {
    const r = falso([
      [
        () => true,
        {
          status: 401,
          json: {
            error: {
              code: -304,
              message: {
                lang: "en-us",
                value: "Fail to get DB Credentials from SLD",
              },
            },
          },
        },
      ],
    ]);
    await expect(sap(cred, r.http).testar()).rejects.toThrow(
      /recusou o login: Fail to get DB Credentials.*CompanyDB/,
    );
  });
});

test("chave keeps distinct ERP keys distinct, inside externoId's alphabet", () => {
  const ids = [
    chave("A@B"),
    chave("A_B"),
    chave("A B"),
    chave("a-b", "c"),
    chave("a", "b-c"),
    chave("Çaixa"),
  ];
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) expect(id).toMatch(/^[\w.:-]+$/);
  // Plain codes stay as they are.
  expect(chave("01", "CMP", "000777", "", "NF")).toBe("01-CMP-000777--NF");
});

test("paginar stops at the cap and names the list", async () => {
  const truncados: string[] = [];
  let chamadas = 0;
  const itens = await paginar(
    "contas a pagar",
    truncados,
    async () => {
      chamadas++;
      return { itens: [1], proxima: true };
    },
    3,
  );
  expect([itens.length, chamadas, truncados]).toEqual([
    3,
    3,
    ["contas a pagar"],
  ]);
});

test("a payment only goes out for an id shaped like the ERP's own", async () => {
  // Answers everything: what matters is that nothing is ever asked.
  const f = falso([[() => true, { json: {} }]]);
  const adaptadores = {
    bling: bling(
      {
        clientId: "c",
        clientSecret: "s",
        accessToken: "a",
        refreshToken: "r",
        expiraEm: Date.now() + 3_600_000,
      },
      f.http,
      async () => {},
      0,
    ),
    omie: omie({ appKey: "k", appSecret: "s" }, f.http),
    sap: sap(
      {
        url: "https://sap.cliente.com.br:50000/b1s/v1",
        companyDb: "SBO",
        usuario: "u",
        senha: "s",
        contaBaixa: "1.1",
      },
      f.http,
    ),
  };
  const baixa = (
    externoId: string,
    natureza: "pagar" | "receber" = "pagar",
  ) => ({
    codigo: "K0123456789abcdef012",
    externoId,
    natureza,
    valor: 1000,
    data: "2026-12-14",
  });
  const ruins: [keyof typeof adaptadores, string, ("pagar" | "receber")?][] = [
    ["bling", "bling:cp:.."],
    ["bling", "bling:cp:1/../../borderos/9"],
    ["bling", "bling:cr:10"], // receber id on a pagar
    ["bling", "omie:cp:10"],
    ["omie", "omie:cp:12a"],
    ["omie", "omie:cp:99999999999999999"], // past a safe JSON number
    ["omie", "omie:cp:10", "receber"],
    ["sap", "sap:inv:10"],
    ["sap", "sap:pinv:1)?$x=1"],
  ];
  for (const [erp, ext, natureza] of ruins) {
    await expect(
      adaptadores[erp].baixar?.(baixa(ext, natureza)),
    ).rejects.toThrow(/não tem um id válido/);
    if (erp === "bling")
      await expect(adaptadores.bling.procurar?.(baixa(ext))).rejects.toThrow(
        /não tem um id válido/,
      );
  }
  expect(f.pedidos).toEqual([]);
});

describe("fase 2: categorias, centros de custo e NF-e", () => {
  const credBling = {
    clientId: "c",
    clientSecret: "s",
    accessToken: "t",
    refreshToken: "r",
    expiraEm: Date.now() + 3_600_000,
  };
  const procNfe = '<nfeProc versao="4.00"><NFe/></nfeProc>';

  // Shapes from the Bling OpenAPI and the live API (December 2026).
  test("Bling: category and history from the detail, NF-e XML, cancelled by key", async () => {
    const f = falso([
      [
        (p) => p.url.includes("/contas/pagar?"),
        {
          json: {
            data: [
              { id: 70, situacao: 1, vencimento: "2026-12-28", valor: 321.45 },
              { id: 71, situacao: 1, vencimento: "2026-12-29", valor: 10 },
              { id: 72, situacao: 2, vencimento: "2026-12-01", valor: 10 },
            ],
          },
        },
      ],
      [(p) => p.url.includes("/contas/receber?"), { json: { data: [] } }],
      [(p) => p.url.includes("/contatos?"), { json: { data: [] } }],
      [
        (p) => p.url.includes("/categorias/receitas-despesas?"),
        {
          json: {
            data: [
              {
                id: 9,
                idCategoriaPai: 0,
                descricao: "Energia Elétrica",
                tipo: 1,
              },
            ],
          },
        },
      ],
      [
        (p) => p.url.endsWith("/contas/pagar/70"),
        {
          json: {
            data: {
              id: 70,
              historico: "Conta de luz dezembro",
              categoria: { id: 9 },
            },
          },
        },
      ],
      [
        (p) => p.url.includes("/nfe?tipo=1"),
        {
          json: {
            data: [
              { id: 1, situacao: 5, chaveAcesso: "1".repeat(44) },
              { id: 2, situacao: 6, chaveAcesso: "2".repeat(44) },
              { id: 3, situacao: 2, chaveAcesso: "3".repeat(44) },
              { id: 4, situacao: 1, chaveAcesso: "" },
              { id: 5, situacao: 5, chaveAcesso: "5".repeat(44) },
              { id: 6, situacao: 5, chaveAcesso: "6".repeat(44) },
            ],
          },
        },
      ],
      [(p) => p.url.includes("/nfe?tipo=0"), { json: { data: [] } }],
      [(p) => p.url.endsWith("/nfe/1"), { json: { data: { xml: procNfe } } }],
      [
        (p) => p.url.endsWith("/nfe/2"),
        { json: { data: { xml: "https://www.bling.com.br/x/nfe.xml" } } },
      ],
      [
        (p) => p.url === "https://www.bling.com.br/x/nfe.xml",
        { texto: procNfe },
      ],
      [
        (p) => p.url.endsWith("/nfe/6"),
        { json: { data: { xml: "https://evil.example/nfe.xml" } } },
      ],
    ]);
    const a = bling(credBling, f.http, async () => {}, 0);
    const r = await a.importar({
      notas: true,
      // 71: Konto already has its category; 5: already imported.
      pular: new Set(["bling:cp:71"]),
      chaves: new Set(["5".repeat(44)]),
    });
    expect(r.titulos.find((t) => t.externoId === "bling:cp:70")).toMatchObject({
      descricao: "Conta de luz dezembro",
      descricaoProvisoria: false,
      categoria: "Energia Elétrica",
    });
    const urls = f.pedidos.map((p) => p.url);
    expect(urls.some((u) => u.endsWith("/contas/pagar/71"))).toBe(false);
    expect(urls.some((u) => u.endsWith("/contas/pagar/72"))).toBe(false);
    expect(urls.some((u) => u.endsWith("/nfe/5"))).toBe(false);
    // Only Bling's own https links are fetched.
    expect(urls).not.toContain("https://evil.example/nfe.xml");
    expect(r.notas).toEqual([procNfe, procNfe]);
    expect(r.canceladas).toEqual(["3".repeat(44)]);
    expect(r.avisos?.join()).toMatch(/1 NF-e veio do Bling sem XML/);
    // Without a pedido (old callers) nothing extra is read.
    const antes = f.pedidos.length;
    await a.importar();
    expect(
      f.pedidos.slice(antes).some((p) => /categorias|\/nfe|\/70$/.test(p.url)),
    ).toBe(false);
  });

  test("Bling: a missing scope names it; optional data only warns", async () => {
    const proibido = {
      status: 403,
      json: {
        error: {
          type: "insufficient_scope",
          message: "insufficient_scope",
          description:
            "The request requires higher privileges than provided by the access token",
        },
      },
    };
    const f = falso([
      [(p) => p.url.includes("/categorias/"), proibido],
      [(p) => p.url.includes("/nfe?"), proibido],
      [
        (p) => p.url.includes("/contas/pagar?"),
        { json: { data: [{ id: 70, situacao: 1, valor: 1 }] } },
      ],
      [(p) => p.url.includes("/contas/receber?"), { json: { data: [] } }],
      [(p) => p.url.includes("/contatos?"), { json: { data: [] } }],
    ]);
    const r = await bling(credBling, f.http, async () => {}, 0).importar({
      notas: true,
    });
    // Both windows list the same conta; the sync dedupes by externoId.
    expect(new Set(r.titulos.map((t) => t.externoId))).toEqual(
      new Set(["bling:cp:70"]),
    );
    expect(r.avisos).toEqual([
      expect.stringMatching(
        /adicione o escopo "Categorias Receitas e Despesas" no aplicativo do Bling e clique em Autorizar de novo/,
      ),
      expect.stringMatching(/escopo "Notas Fiscais"/),
    ]);
    // A core list without its scope fails the sync with the same advice.
    const g = falso([[(p) => p.url.includes("/contatos?"), proibido]]);
    await expect(
      bling(credBling, g.http, async () => {}, 0).importar(),
    ).rejects.toThrow(/escopo "Clientes e Fornecedores"/);
  });

  test("Bling: one conta detail or NF-e that fails is skipped, títulos still come", async () => {
    const f = falso([
      [(p) => p.url.includes("/categorias/"), { json: { data: [] } }],
      [(p) => /\/contas\/pagar\/71$/.test(p.url), { status: 500, json: {} }],
      [
        (p) => /\/contas\/pagar\/72$/.test(p.url),
        { json: { data: { historico: "Aluguel" } } },
      ],
      [
        (p) => p.url.includes("/nfe?tipo=1"),
        { json: { data: [{ id: 9, situacao: 6, chaveAcesso: "1" }] } },
      ],
      [(p) => p.url.includes("/nfe?"), { json: { data: [] } }],
      [(p) => p.url.includes("/nfe/9"), { status: 429, json: {} }],
      [
        (p) => p.url.includes("/contas/pagar?"),
        {
          json: {
            data: [
              { id: 71, situacao: 1, valor: 1 },
              { id: 72, situacao: 1, valor: 1 },
            ],
          },
        },
      ],
      [(p) => p.url.includes("/contas/receber?"), { json: { data: [] } }],
      [(p) => p.url.includes("/contatos?"), { json: { data: [] } }],
    ]);
    const r = await bling(credBling, f.http, async () => {}, 0).importar({
      notas: true,
    });
    expect(
      r.titulos.find((t) => t.externoId === "bling:cp:72")?.descricao,
    ).toBe("Aluguel");
    expect(r.titulos.some((t) => t.externoId === "bling:cp:71")).toBe(true);
    expect(r.notas).toEqual([]);
    expect(r.avisos).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/conta\(s\) do Bling sem detalhe/),
        expect.stringMatching(/NF-e do Bling não lida/),
      ]),
    );
  });

  // Shapes from the Omie docs (geral/categorias, financas/contapagar,
  // produtos/nfconsultar, produtos/dfedocs).
  test("Omie: category and department from the list, split left empty, NF-e XML", async () => {
    const chamada = (nome: string) => (p: Pedido) => corpo(p).call === nome;
    const conta = (id: number, extra: object) => ({
      codigo_lancamento_omie: id,
      data_vencimento: "20/12/2026",
      valor_documento: 10,
      status_titulo: "A VENCER",
      ...extra,
    });
    const f = falso([
      [
        chamada("ListarClientes"),
        { json: { pagina: 1, total_de_paginas: 1, clientes_cadastro: [] } },
      ],
      [
        chamada("ListarCategorias"),
        {
          json: {
            pagina: 1,
            total_de_paginas: 1,
            categoria_cadastro: [
              { codigo: "2.01.01", descricao: "Energia Elétrica" },
              { codigo: "2.01.02", descricao: "Aluguel" },
            ],
          },
        },
      ],
      [
        chamada("ListarContasPagar"),
        {
          json: {
            pagina: 1,
            total_de_paginas: 1,
            conta_pagar_cadastro: [
              conta(1, {
                codigo_categoria: "2.01.01",
                distribuicao: [{ cCodDep: "D1", cDesDep: "Loja Centro" }],
              }),
              conta(2, {
                codigo_categoria: "",
                categorias: [
                  { codigo_categoria: "2.01.01" },
                  { codigo_categoria: "2.01.02" },
                ],
                distribuicao: [
                  { cCodDep: "D1", cDesDep: "Loja Centro" },
                  { cCodDep: "D2", cDesDep: "Fábrica" },
                ],
              }),
              conta(3, {
                codigo_categoria: "",
                categorias: [{ codigo_categoria: "2.01.02" }],
              }),
            ],
          },
        },
      ],
      [
        chamada("ListarContasReceber"),
        {
          json: { pagina: 1, total_de_paginas: 1, conta_receber_cadastro: [] },
        },
      ],
      [
        chamada("ListarNF"),
        {
          json: {
            pagina: 1,
            total_de_paginas: 1,
            nfCadastro: [
              {
                compl: { nIdNF: 11, cChaveNFe: "1".repeat(44) },
                ide: { dCan: "" },
              },
              {
                compl: { nIdNF: 12, cChaveNFe: "2".repeat(44) },
                ide: { dCan: "10/12/2026" },
              },
              { compl: { nIdNF: 13, cChaveNFe: "3".repeat(44) }, ide: {} },
            ],
          },
        },
      ],
      [
        chamada("ObterNfe"),
        { json: { nChaveNfe: "1".repeat(44), cXmlNfe: procNfe } },
      ],
    ]);
    const r = await omie({ appKey: "1", appSecret: "s" }, f.http).importar({
      notas: true,
      chaves: new Set(["3".repeat(44)]),
    });
    const t = (id: number) =>
      r.titulos.find((x) => x.externoId === `omie:cp:${id}`);
    expect(t(1)).toMatchObject({
      categoria: "Energia Elétrica",
      centroCusto: "Loja Centro",
    });
    expect(t(2)).toMatchObject({
      categoria: undefined,
      centroCusto: undefined,
    });
    expect(t(3)).toMatchObject({ categoria: "Aluguel" });
    expect(r.notas).toEqual([procNfe]);
    expect(r.canceladas).toEqual(["2".repeat(44)]);
    // Omie refuses unknown tags: each call gets only its own filters.
    const param = (nome: string) =>
      corpo(f.pedidos.find((p) => corpo(p).call === nome) as Pedido).param[0];
    expect(param("ListarCategorias")).toEqual({
      pagina: 1,
      registros_por_pagina: 100,
    });
    expect(Object.keys(param("ListarNF")).sort()).toEqual([
      "dEmiFinal",
      "dEmiInicial",
      "pagina",
      "registros_por_pagina",
      "tpNF",
    ]);
    expect(param("ObterNfe")).toEqual({ nIdNfe: 11 });
  });
});

// GET /nfe and GET /nfe/{id} as in Bling's OpenAPI (situacao: 2 Cancelada,
// 5 Autorizada, 6 Emitida DANFE, 7 Registrada, i.e. imported).
describe("Bling: a NF-e the account sent confirms the company", () => {
  const cnpj = "11222333000181";
  const cred = {
    clientId: "c",
    clientSecret: "s",
    accessToken: "t",
    refreshToken: "r",
    expiraEm: Date.now() + 3_600_000,
  };
  type Nota = {
    situacao?: number;
    tipo?: number;
    detalhe?: number;
    nota?: { chave: string; xml: string };
  };
  async function testar(notas: Nota[]) {
    const lista = notas.map((n, i) => ({
      id: i + 1,
      tipo: n.tipo ?? 1,
      situacao: n.situacao ?? 5,
      chaveAcesso: (n.nota ?? nfeDeTeste(cnpj)).chave,
    }));
    const f = falso([
      [(p) => p.url.includes("/nfe?"), { json: { data: lista } }],
      ...notas.map((n, i): [(p: Pedido) => boolean, { json: unknown }] => [
        (p) => p.url.endsWith(`/nfe/${i + 1}`),
        {
          json: {
            data: {
              ...lista[i],
              situacao: n.detalhe ?? n.situacao ?? 5,
              xml: (n.nota ?? nfeDeTeste(cnpj)).xml,
            },
          },
        },
      ]),
    ]);
    const ok = await bling(cred, f.http, async () => {}, 0).emitiuNota?.(cnpj);
    return { ok, pedidos: f.pedidos };
  }

  test("its own authorized note does, and the search stops there", async () => {
    const r = await testar([{}, {}]);
    expect(r.ok).toBe(true);
    expect(r.pedidos).toHaveLength(2);
    expect(r.pedidos[0]?.url).toMatch(/\/nfe\?tipo=1&situacao=5&/);
  });

  test.each<[string, Nota]>([
    ["imported (Registrada)", { situacao: 7 }],
    ["cancelled", { situacao: 2 }],
    ["cancelled since the list", { detalhe: 2 }],
    ["DANFE printed (origin not documented)", { situacao: 6 }],
    ["entrada", { tipo: 0 }],
    ["homologação", { nota: nfeDeTeste(cnpj, { tpAmb: "2" }) }],
    ["another CNPJ's", { nota: nfeDeTeste("99888777000166") }],
    [
      "a key with a wrong check digit",
      {
        nota: {
          ...nfeDeTeste(cnpj),
          chave: nfeDeTeste(cnpj).chave.replace(/.$/, (d) =>
            String((Number(d) + 1) % 10),
          ),
        },
      },
    ],
    ["without the XML", { nota: { ...nfeDeTeste(cnpj), xml: "" } }],
  ])("%s does not", async (_nome, nota) => {
    expect((await testar([nota])).ok).toBe(false);
  });

  test("at most one list and three notes a sync", async () => {
    const nota = nfeDeTeste(cnpj, { tpAmb: "2" });
    const r = await testar(Array.from({ length: 10 }, () => ({ nota })));
    expect(r.ok).toBe(false);
    expect(r.pedidos).toHaveLength(4);
  });

  test("Omie, Protheus and SAP cannot tell: they never confirm", () => {
    const http = falso([]).http;
    expect(
      omie({ appKey: "1", appSecret: "s" } as never, http).emitiuNota,
    ).toBeUndefined();
    expect(
      totvs({ url: "https://x" } as never, http).emitiuNota,
    ).toBeUndefined();
    expect(sap({ url: "https://x" } as never, http).emitiuNota).toBeUndefined();
  });
});
