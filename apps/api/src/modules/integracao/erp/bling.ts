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

    async importar() {
      const truncados: string[] = [];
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
        titulos: [
          ...pagar.map(tituloDe("pagar")),
          ...receber.map(tituloDe("receber")),
        ],
        truncados: [...new Set(truncados)],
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
