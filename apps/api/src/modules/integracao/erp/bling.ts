// Bling API v3: OAuth 2.0 authorization code. Until Konto has an official
// app, each company creates a private app in its own Bling and gives us its
// client_id/client_secret. Token calls use HTTP Basic (client_id:secret);
// the code lasts 30 s, the refresh token 30 days. Limits: 3 requests/s and
// 120.000/day per account, HTTP 429 beyond. Docs:
// https://developer.bling.com.br/aplicativos, https://developer.bling.com.br/limites
// and the OpenAPI behind https://developer.bling.com.br/referencia. There:
// list items of contas a pagar carry only {id, situacao, vencimento, valor}
// (receber adds dataEmissao). The live API also sends contato {id} on both
// lists (checked against a trial account), so títulos keep their pessoa
// when it is there; date filters span at most a year
// (receber defaults to the last year); /baixar takes valorRecebido for both
// and answers bordero.id. Checked live: /baixar works without portador and
// categoria (the conta is settled with no Caixas e bancos entry), the conta
// lists its borderôs, and DELETE /borderos/{id} undoes a baixa but needs
// the app's "Borderôs" scope.
//
// Phase 2 (checked live too): GET /categorias/receitas-despesas lists
// {id, idCategoriaPai, descricao, tipo}; a conta's category is only in its
// detail (categoria.id, with historico) since /contas/pagar ignores the
// idsCategorias[] filter. GET /nfe (tipo 0 entrada / 1 saída, situacao 2
// cancelada, 5 autorizada, 6 emitida DANFE) and GET /nfe/{id} with `xml`.
// A token without a resource's scope gets 403 insufficient_scope
// (https://developer.bling.com.br/erros-comuns#forbidden).
import { emitenteDaChave, nfeEmitidaPor } from "@gestor-financeiro/auth/nfe";
import {
  type Adaptador,
  type Baixa,
  type BaixaEnviada,
  centavos,
  chave,
  dia,
  ErroErp,
  type Http,
  idNoErp,
  ler,
  MAX_NFE,
  motivo,
  type Pedido,
  paginar,
  type TituloErp,
  vazio,
} from "./tipos";

export type CredBling = {
  clientId: string;
  clientSecret: string;
  // Bling's portador (conta financeira) id for payments; empty = no baixas.
  portadorId?: string;
  accessToken?: string;
  refreshToken?: string;
  expiraEm?: number;
};

const API = "https://api.bling.com.br/Api/v3";
const AUTORIZAR = "https://www.bling.com.br/Api/v3/oauth/authorize";

export const blingAutorizacao = (clientId: string, estado: string) =>
  `${AUTORIZAR}?${new URLSearchParams({ response_type: "code", client_id: clientId, state: estado })}`;

// Validation errors carry the real reason in fields[].msg ("Esta conta já
// foi baixada"); description alone is generic.
const erroBling = (b: Record<string, unknown>) => {
  const e = b.error as
    | { message?: string; description?: string; fields?: { msg?: string }[] }
    | undefined;
  const campos = (e?.fields ?? []).map((f) => f.msg).filter(Boolean);
  return (
    [e?.description || e?.message, ...campos].filter(Boolean).join(" ") ||
    (b.error_description as string | undefined)
  );
};

/** Code or refresh token for a new access token; returns updated creds. */
export async function blingToken(
  c: CredBling,
  http: Http,
  corpo: Record<string, string>,
): Promise<CredBling> {
  const r = await http(`${API}/oauth/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`,
    },
    body: new URLSearchParams(corpo).toString(),
  });
  // A refresh token Bling revoked (the app's scopes changed, or access was
  // removed): only a new authorization brings the connection back.
  if (
    r.status === 400 &&
    corpo.grant_type === "refresh_token" &&
    r.texto?.includes("invalid_grant")
  ) {
    throw new ErroErp(
      "O Bling revogou a autorização do Konto (acontece quando os escopos do app mudam). Clique em Autorizar de novo.",
      "reconectar",
    );
  }
  if (r.status === 400 || r.status === 401) {
    throw new ErroErp(
      "O Bling recusou a autorização. Confira Client Id e Client Secret e autorize de novo.",
    );
  }
  const t = ler<{
    access_token?: unknown;
    refresh_token?: unknown;
    expires_in?: unknown;
  } | null>(r, "Bling", erroBling);
  // A 200 without usable tokens would show "conectado" and then fail every
  // sync: refused here like any other failed exchange.
  const texto = (v: unknown): v is string => typeof v === "string" && !!v;
  if (
    !texto(t?.access_token) ||
    !texto(t.refresh_token) ||
    (t.expires_in !== undefined &&
      !(typeof t.expires_in === "number" && t.expires_in > 0))
  ) {
    throw new ErroErp(
      "O Bling não devolveu os tokens da autorização. Autorize de novo.",
    );
  }
  return {
    ...c,
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiraEm:
      Date.now() + ((t.expires_in as number | undefined) ?? 21_600) * 1000,
  };
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The scope a path needs, as Bling names it in the app's scope list. */
const escopos: [RegExp, string][] = [
  [/^\/contatos/, "Clientes e Fornecedores"],
  [/^\/contas\/pagar/, "Contas a Pagar"],
  [/^\/contas\/receber/, "Contas a Receber"],
  [/^\/categorias/, "Categorias Receitas e Despesas"],
  [/^\/nfe/, "Notas Fiscais"],
  [/^\/borderos/, "Borderôs"],
];

/** Missing scope: the message says which one, and what to do. */
export const semEscopo = (caminho: string) => {
  const nome = escopos.find(([r]) => r.test(caminho))?.[1];
  return new ErroErp(
    nome
      ? `O Bling recusou o acesso (HTTP 403): adicione o escopo "${nome}" no aplicativo do Bling e clique em Autorizar de novo.`
      : "O Bling recusou o acesso (HTTP 403): confira os escopos do aplicativo e autorize de novo.",
    "escopo",
  );
};

// ponytail: details (category, history) per sync, ~35 s at 3 req/s; the
// rest come in the next syncs, as categorized títulos are skipped.
export const MAX_DETALHES = 100;
// NF-e of the last 90 days each sync; older ones go by XML upload.
const DIAS_NFE = 90;
/** Notes opened per sync looking for the one that confirms the company. */
const MAX_PROVAS = 3;

type Conta = {
  id: number;
  situacao?: number;
  vencimento?: string;
  dataEmissao?: string;
  valor?: number;
  // Not in the OpenAPI, but sent by the live API on both lists.
  contato?: { id?: number };
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dias = (n: number) => new Date(Date.now() + n * 86_400_000);
// Two windows of at most a year each (Bling refuses longer periods): due in
// the last year, and due in the next one.
const janelas = () => [
  [iso(dias(-365)), iso(dias(0))],
  [iso(dias(1)), iso(dias(365))],
];

/**
 * `salvar` persists refreshed tokens (encrypted) as soon as Bling issues
 * them: the old refresh token stops working.
 */
export function bling(
  inicial: CredBling,
  http: Http,
  salvar: (c: CredBling) => Promise<void>,
  espera = 350,
): Adaptador {
  let c = inicial;

  async function renovar() {
    if (!c.refreshToken) {
      throw new ErroErp(
        "Falta autorizar o Konto no Bling. Clique em Autorizar.",
      );
    }
    c = await blingToken(c, http, {
      grant_type: "refresh_token",
      refresh_token: c.refreshToken,
    });
    await salvar(c);
  }

  async function get<T>(caminho: string, metodo = "GET", body?: object) {
    if (!c.accessToken || (c.expiraEm ?? 0) < Date.now() + 60_000) {
      await renovar();
    }
    for (let tentativa = 0; ; tentativa++) {
      // ponytail: fixed spacing keeps under 3 req/s for one sync at a time.
      await pausa(espera);
      const r = await http(`${API}${caminho}`, {
        method: metodo,
        headers: {
          Authorization: `Bearer ${c.accessToken}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (r.status === 401 && tentativa === 0) {
        await renovar();
        continue;
      }
      if (r.status === 403) throw semEscopo(caminho);
      return ler<T>(r, "Bling", erroBling);
    }
  }

  const listar = <T>(nome: string, caminho: string, truncados: string[]) =>
    paginar<T>(nome, truncados, async (pagina) => {
      const sep = caminho.includes("?") ? "&" : "?";
      const r = await get<{ data?: T[] }>(
        `${caminho}${sep}pagina=${pagina}&limite=100`,
      );
      const data = r?.data ?? [];
      return { itens: data, proxima: data.length === 100 };
    });

  const caminhoConta = (b: Baixa) =>
    `/contas/${b.natureza === "pagar" ? "pagar" : "receber"}/${idNoErp(b, "bling", { pagar: "cp", receber: "cr" })}`;

  /**
   * A send without answer: the conta lists its borderôs, and ours carries
   * the Konto code in its historico. Any error (no Borderôs scope, 404) is
   * thrown: null means Bling answered that the payment is not there.
   */
  async function procurar(b: Baixa) {
    for (const id of (await borderos(b)).toReversed()) {
      const x = await get<{ data?: { historico?: string } }>(`/borderos/${id}`);
      if (!x?.data || typeof x.data !== "object") vazio(null, "Bling");
      if (x.data?.historico?.includes(`(${b.codigo})`)) return id;
    }
    return null;
  }

  /**
   * The conta's borderôs. An answer without the conta (`{}`, empty) is no
   * answer: never read as "no payments there".
   */
  async function borderos(b: Baixa) {
    const r = await get<{ data?: { borderos?: unknown } }>(caminhoConta(b));
    if (!r?.data || typeof r.data !== "object") vazio(null, "Bling");
    const lista = r.data?.borderos ?? [];
    if (!Array.isArray(lista)) vazio(null, "Bling");
    return (lista as unknown[]).map(String);
  }

  /**
   * Category and history from each open conta's detail (the lists carry
   * neither), skipping those Konto already has a category for. A category
   * goes by its name: the sync matches it to the plano de contas.
   */
  async function detalhar(
    titulos: TituloErp[],
    pedido: Pedido,
    avisos: string[],
  ) {
    const abertos = titulos.filter(
      (t) => t.situacao === "aberto" && !pedido.pular?.has(t.externoId),
    );
    if (!abertos.length) return;
    const categorias = new Map(
      (
        await listar<{ id: number; descricao?: string }>(
          "categorias",
          "/categorias/receitas-despesas",
          [],
        )
      ).map((c) => [String(c.id), (c.descricao ?? "").trim()]),
    );
    let falhas = 0;
    for (const t of abertos.slice(0, MAX_DETALHES)) {
      const [, tipo, id] = t.externoId.split(":");
      // One conta that fails (404, 429, 5xx) is skipped, not the sync. A
      // missing scope stops the loop: every other conta would fail too.
      const r = await get<{
        data?: { historico?: string; categoria?: { id?: number } };
      }>(`/contas/${tipo === "cp" ? "pagar" : "receber"}/${id}`).catch((e) => {
        if (e instanceof ErroErp && e.codigo === "escopo") throw e;
        falhas++;
        return null;
      });
      const historico = r?.data?.historico?.trim();
      if (historico) {
        t.descricao = historico.slice(0, 200);
        t.descricaoProvisoria = false;
      }
      const cat = r?.data?.categoria?.id;
      if (cat) t.categoria = categorias.get(String(cat)) || undefined;
    }
    if (falhas)
      avisos.push(
        `${falhas} conta(s) do Bling sem detalhe (categoria e histórico) nesta sincronização`,
      );
    if (abertos.length > MAX_DETALHES)
      avisos.push(
        `Categorias lidas de ${MAX_DETALHES} de ${abertos.length} contas em aberto; as demais vêm nas próximas sincronizações`,
      );
  }

  /**
   * Authorized NF-e XML of the last DIAS_NFE days, issued and received,
   * skipping the keys Konto already has; cancelled ones by key.
   * ponytail: `xml` was not seen live (the trial account cannot authorize
   * an NF-e): inline XML is used, a bling.com.br https link is fetched,
   * anything else is reported.
   */
  async function nfes(pedido: Pedido, truncados: string[], avisos: string[]) {
    const de = iso(dias(-DIAS_NFE));
    const ate = iso(dias(0));
    const lista: {
      id: number;
      situacao?: number;
      chaveAcesso?: string;
    }[] = [];
    for (const tipo of [1, 0])
      lista.push(
        ...(await listar<(typeof lista)[number]>(
          "notas fiscais",
          `/nfe?tipo=${tipo}&dataEmissaoInicial=${de} 00:00:00&dataEmissaoFinal=${ate} 23:59:59`,
          truncados,
        )),
      );
    const notas: string[] = [];
    const canceladas: string[] = [];
    let semXml = 0;
    let falhas = 0;
    let baixadas = 0;
    for (const n of lista) {
      const chave = String(n.chaveAcesso ?? "");
      if (n.situacao === 2) {
        if (/^\d{44}$/.test(chave)) canceladas.push(chave);
        continue;
      }
      if (n.situacao !== 5 && n.situacao !== 6) continue;
      if (pedido.chaves?.has(chave)) continue;
      if (baixadas++ >= MAX_NFE) continue;
      try {
        const r = await get<{ data?: { xml?: string } }>(`/nfe/${n.id}`);
        const xml = await conteudo(r?.data?.xml);
        if (xml) notas.push(xml);
        else semXml++;
      } catch (e) {
        if (e instanceof ErroErp && e.codigo === "escopo") throw e;
        falhas++;
      }
    }
    if (baixadas > MAX_NFE)
      avisos.push(
        `NF-e lidas: ${MAX_NFE} de ${baixadas}; as demais vêm nas próximas sincronizações`,
      );
    if (falhas)
      avisos.push(`${falhas} NF-e do Bling não lida(s) nesta sincronização`);
    if (semXml)
      avisos.push(
        `${semXml} ${semXml === 1 ? "NF-e veio" : "NF-e vieram"} do Bling sem XML: importe pelo módulo Fiscal`,
      );
    return { notas, canceladas };
  }

  async function conteudo(xml?: string) {
    const s = xml?.trim() ?? "";
    if (s.startsWith("<")) return s;
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return null;
    }
    // Only Bling's own https links: never a URL the answer could point
    // anywhere else.
    if (
      u.protocol !== "https:" ||
      !(u.hostname === "bling.com.br" || u.hostname.endsWith(".bling.com.br"))
    )
      return null;
    await pausa(espera);
    const r = await http(u.toString());
    return r.status === 200 && r.texto?.trim().startsWith("<")
      ? r.texto.trim()
      : null;
  }

  const tituloDe =
    (natureza: "pagar" | "receber") =>
    (x: Conta): TituloErp => ({
      externoId: `bling:${natureza === "pagar" ? "cp" : "cr"}:${chave(x.id)}`,
      natureza,
      // ponytail: the list has no history or document; reading each
      // conta's detail costs one request (3/s). Konto keeps what was typed.
      descricao: `${natureza === "pagar" ? "Conta a pagar" : "Conta a receber"} Bling ${x.id}`,
      descricaoProvisoria: true,
      valor: centavos(x.valor),
      vencimento: dia(x.vencimento),
      competencia: dia(x.dataEmissao) || undefined,
      pessoa: x.contato?.id ? `bling:${chave(x.contato.id)}` : undefined,
      // situacao: 1 aberto, 2 pago, 3 parcial, 4 devolvido, 5 cancelado,
      // 6 devolvido parcial, 7 confirmado. ponytail: parcial and devolvido
      // parcial stay open for the full amount.
      situacao:
        x.situacao === 4 || x.situacao === 5
          ? "cancelado"
          : x.situacao === 2
            ? "pago"
            : "aberto",
    });

  return {
    async testar() {
      await get("/contatos?pagina=1&limite=1");
      return "Conectado ao Bling";
    },

    /**
     * Only "5 Autorizada": the OpenAPI defines it as "Sucesso no envio", and
     * "Registrada" as "Notas importadas no sistema" (situações da nota
     * fiscal, schema ContasReceberDadosOrigemDTO, which numbers them one
     * higher than /nfe). "6 Emitida DANFE" is left out: the docs do not say
     * whether printing an imported note's DANFE leads there.
     * One list and at most MAX_PROVAS notes, stopping at the first proof.
     */
    async emitiuNota(cnpj) {
      const r = await get<{
        data?: {
          id: number;
          tipo?: number;
          situacao?: number;
          chaveAcesso?: string;
        }[];
      }>(
        `/nfe?tipo=1&situacao=5&dataEmissaoInicial=${iso(dias(-364))} 00:00:00&dataEmissaoFinal=${iso(dias(0))} 23:59:59&pagina=1&limite=100`,
      );
      const candidatas = (r?.data ?? []).filter(
        (n) =>
          n.tipo === 1 &&
          n.situacao === 5 &&
          emitenteDaChave(String(n.chaveAcesso ?? "")) === cnpj,
      );
      for (const n of candidatas.slice(0, MAX_PROVAS)) {
        const d = await get<{ data?: { situacao?: number; xml?: string } }>(
          `/nfe/${n.id}`,
        );
        if (d?.data?.situacao !== 5) continue;
        const xml = await conteudo(d.data.xml);
        if (xml && nfeEmitidaPor(xml, String(n.chaveAcesso), cnpj)) return true;
      }
      return false;
    },

    async importar(pedido?: Pedido) {
      const truncados: string[] = [];
      const avisos: string[] = [];
      // criterio=1: every contact, also "sem movimentação" (situacao S).
      const contatos = await listar<{
        id: number;
        nome?: string;
        numeroDocumento?: string;
        telefone?: string;
        celular?: string;
        situacao?: string;
      }>("contatos", "/contatos?criterio=1", truncados);
      const pagar: Conta[] = [];
      const receber: Conta[] = [];
      for (const [de, ate] of janelas()) {
        pagar.push(
          ...(await listar<Conta>(
            "contas a pagar",
            `/contas/pagar?dataVencimentoInicial=${de}&dataVencimentoFinal=${ate}`,
            truncados,
          )),
        );
        receber.push(
          ...(await listar<Conta>(
            "contas a receber",
            `/contas/receber?tipoFiltroData=V&dataInicial=${de}&dataFinal=${ate}`,
            truncados,
          )),
        );
      }
      const titulos = [
        ...pagar.map(tituloDe("pagar")),
        ...receber.map(tituloDe("receber")),
      ];
      // Optional data: any failure (missing scope, 5xx) is a warning;
      // contacts and títulos are always written.
      const opcional = async (nome: string, fn: () => Promise<void>) => {
        try {
          await fn();
        } catch (e) {
          avisos.push(
            e instanceof ErroErp && e.codigo === "escopo"
              ? e.message
              : `${nome} não lidas: ${motivo(e)}`,
          );
        }
      };
      let notas: string[] = [];
      let canceladas: string[] = [];
      if (pedido) {
        await opcional("Categorias", () => detalhar(titulos, pedido, avisos));
        if (pedido.notas)
          await opcional("Notas fiscais", async () => {
            ({ notas, canceladas } = await nfes(pedido, truncados, avisos));
          });
      }
      return {
        // The list has no client/supplier type: the sync infers it from the
        // títulos each contact appears in, or defaults to client.
        pessoas: contatos
          .filter(
            (x) => !x.situacao || x.situacao === "A" || x.situacao === "S",
          )
          .map((x) => ({
            externoId: `bling:${chave(x.id)}`,
            nome: (x.nome ?? "").trim(),
            documento: x.numeroDocumento || undefined,
            telefone: x.telefone || x.celular || undefined,
            cliente: false,
            fornecedor: false,
          })),
        titulos,
        truncados: [...new Set(truncados)],
        notas,
        canceladas,
        avisos,
      };
    },

    async baixar(b: Baixa) {
      const r = await get<
        { data?: { bordero?: { id?: number } } } & {
          bordero?: { id?: number };
        }
      >(`${caminhoConta(b)}/baixar`, "POST", {
        data: b.data,
        usarDataVencimento: false,
        // Without a portador the conta is settled with no cash entry.
        ...(inicial.portadorId
          ? { portador: { id: Number(inicial.portadorId) } }
          : {}),
        historico: `Baixa registrada no Konto (${b.codigo})`,
        // Same body for pagar and receber: valorRecebido is the gross amount.
        valorRecebido: b.valor / 100,
      });
      vazio(r, "Bling");
      const bordero = r?.data?.bordero?.id ?? r?.bordero?.id;
      return { baixaId: bordero ? String(bordero) : null };
    },

    procurar,

    async estornar(b: BaixaEnviada) {
      const id = b.baixaId ?? (await procurar(b));
      // Sent and accepted, but not found now: undone by hand, or never
      // stored under our code. Not confirmed: the reversal asks for a check.
      if (!id) {
        throw new ErroErp(
          "Não achei esta baixa no Bling para estornar: confira no Bling e estorne lá se ela existir.",
        );
      }
      // Already undone by hand in Bling: the conta no longer lists it.
      if (!(await borderos(b)).includes(id)) return;
      try {
        await get(`/borderos/${id}`, "DELETE");
      } catch (e) {
        if (e instanceof ErroErp && /HTTP 403/.test(e.message)) {
          throw new ErroErp(
            "O aplicativo do Bling não tem a permissão Borderôs: estorne a baixa no Bling, ou marque a permissão, salve e autorize de novo.",
          );
        }
        throw e;
      }
    },
  };
}
