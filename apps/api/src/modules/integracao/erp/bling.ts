// Bling API v3: OAuth 2.0 authorization code. Until Konto has an official
// app, each company creates a private app in its own Bling and gives us its
// client_id/client_secret. Token calls use HTTP Basic (client_id:secret);
// the code lasts 30 s, the refresh token 30 days. Limits: 3 requests/s and
// 120.000/day per account, HTTP 429 beyond. Docs:
// https://developer.bling.com.br/aplicativos, https://developer.bling.com.br/limites
// and https://developer.bling.com.br/referencia (contatos, contas/pagar,
// contas/receber).
import {
  type Adaptador,
  type Baixa,
  centavos,
  chave,
  dia,
  ErroErp,
  type Http,
  ler,
  MAX_PAGINAS,
  type TituloErp,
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

const erroBling = (b: Record<string, unknown>) => {
  const e = b.error as { message?: string; description?: string } | undefined;
  return e?.description || e?.message;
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
  if (r.status === 400 || r.status === 401) {
    throw new ErroErp(
      "O Bling recusou a autorização. Confira Client Id e Client Secret e autorize de novo.",
    );
  }
  const t = ler<{
    access_token: string;
    refresh_token: string;
    expires_in?: number;
  }>(r, "Bling", erroBling);
  return {
    ...c,
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiraEm: Date.now() + (t.expires_in ?? 21_600) * 1000,
  };
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Conta = {
  id: number;
  situacao?: number;
  vencimento?: string;
  dataEmissao?: string;
  valor?: number;
  numeroDocumento?: string;
  historico?: string;
  contato?: { id?: number };
};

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

  async function listar<T>(caminho: string) {
    const todos: T[] = [];
    for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
      const sep = caminho.includes("?") ? "&" : "?";
      const r = await get<{ data?: T[] }>(
        `${caminho}${sep}pagina=${pagina}&limite=100`,
      );
      const data = r?.data ?? [];
      todos.push(...data);
      if (data.length < 100) break;
    }
    return todos;
  }

  const tituloDe =
    (natureza: "pagar" | "receber") =>
    (x: Conta): TituloErp => ({
      externoId: `bling:${natureza === "pagar" ? "cp" : "cr"}:${chave(x.id)}`,
      natureza,
      descricao: (
        x.historico?.trim() ||
        `${natureza === "pagar" ? "Conta a pagar" : "Conta a receber"} Bling ${x.numeroDocumento || x.id}`
      ).slice(0, 200),
      valor: centavos(x.valor),
      vencimento: dia(x.vencimento),
      competencia: dia(x.dataEmissao) || undefined,
      pessoa: x.contato?.id ? `bling:${chave(x.contato.id)}` : undefined,
      documento: x.numeroDocumento || undefined,
      // situacao: 1 em aberto, 2 recebido/pago, 3 parcial, 4 devolvido,
      // 5 cancelado. ponytail: parcial stays open for the full amount.
      situacao:
        x.situacao === 5 || x.situacao === 4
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
      const contatos = await listar<{
        id: number;
        nome?: string;
        numeroDocumento?: string;
        telefone?: string;
        celular?: string;
        situacao?: string;
      }>("/contatos");
      const pagar = await listar<Conta>("/contas/pagar");
      const receber = await listar<Conta>("/contas/receber");
      return {
        // The list has no client/supplier type: the sync infers it from the
        // títulos each contact appears in.
        pessoas: contatos
          .filter((x) => !x.situacao || x.situacao === "A")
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
      };
    },

    baixar: inicial.portadorId
      ? async (b: Baixa) => {
          const pagar = b.natureza === "pagar";
          const id = b.externoId.split(":").at(-1);
          // ponytail: body per the v3 reference; not run against a real
          // account (no test account). Category comes from the conta itself.
          await get(
            `/contas/${pagar ? "pagar" : "receber"}/${id}/baixar`,
            "POST",
            {
              data: b.data,
              usarDataVencimento: false,
              portador: { id: Number(inicial.portadorId) },
              historico: "Baixa registrada no Konto",
              [pagar ? "valorPago" : "valorRecebido"]: b.valor / 100,
            },
          );
        }
      : undefined,
  };
}
