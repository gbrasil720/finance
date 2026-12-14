import type { Resposta } from "../webhooks";

export type Http = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<Resposta>;

export type Natureza = "pagar" | "receber";

/** A cliente/fornecedor as an ERP lists it, ids already prefixed. */
export type PessoaErp = {
  externoId: string;
  nome: string;
  documento?: string;
  email?: string;
  telefone?: string;
  cliente: boolean;
  fornecedor: boolean;
};

/** A título as an ERP lists it. valor in centavos, dates as YYYY-MM-DD. */
export type TituloErp = {
  externoId: string;
  natureza: Natureza;
  descricao: string;
  valor: number;
  vencimento: string;
  competencia?: string;
  pessoa?: string;
  documento?: string;
  situacao: "aberto" | "pago" | "cancelado";
};

/** A payment made in Konto, going back to the ERP. */
export type Baixa = {
  id: string;
  externoId: string;
  natureza: Natureza;
  valor: number;
  data: string;
};

export type Adaptador = {
  /** Checks the credentials with one cheap call; returns a short note. */
  testar(): Promise<string>;
  importar(): Promise<{ pessoas: PessoaErp[]; titulos: TituloErp[] }>;
  /** Absent when the ERP (or this company's setup) takes no payments back. */
  baixar?: (b: Baixa) => Promise<void>;
};

/**
 * A message the company can act on (shown as "último erro"). `codigo` is a
 * fixed reason for places that cannot carry free text (the OAuth redirect).
 */
export class ErroErp extends Error {
  constructor(
    message: string,
    readonly codigo?: string,
  ) {
    super(message);
  }
}

// Lists stop here: a sync never pages forever through a huge account.
export const MAX_PAGINAS = 50;

export const centavos = (reais: unknown) =>
  Math.round(Number(reais ?? 0) * 100);

/** dd/mm/yyyy (Omie) or yyyymmdd (Protheus) or ISO, to YYYY-MM-DD. */
export function dia(v: unknown) {
  const s = String(v ?? "").trim();
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const compacto = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compacto) return `${compacto[1]}-${compacto[2]}-${compacto[3]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
}

export const diaBr = (iso: string) => iso.split("-").reverse().join("/");

/** Keeps an ERP key inside externoId's alphabet ([\w.:-]). */
export const chave = (...partes: unknown[]) =>
  partes
    .map((p) =>
      String(p ?? "")
        .trim()
        .replace(/[^\w.-]+/g, "_"),
    )
    .join("-");

/**
 * Parses an ERP answer, turning HTTP failures into messages a finance
 * analyst can act on. `erro` pulls the ERP's own message from the body.
 */
export function ler<T>(
  r: Resposta,
  nome: string,
  erro: (corpo: Record<string, unknown>) => unknown = () => undefined,
): T {
  let corpo: unknown = null;
  try {
    corpo = r.texto ? JSON.parse(r.texto) : null;
  } catch {
    if (r.status < 400) {
      throw new ErroErp(
        `O ${nome} respondeu algo que não é JSON. Confira o endereço informado.`,
      );
    }
  }
  if (r.status >= 200 && r.status < 300) return corpo as T;
  const msg = corpo && typeof corpo === "object" ? erro(corpo as never) : null;
  const detalhe =
    typeof msg === "string" && msg ? `: ${msg.slice(0, 300)}` : "";
  if (r.status === 401 || r.status === 403) {
    throw new ErroErp(
      `O ${nome} recusou as credenciais (HTTP ${r.status})${detalhe}. Confira usuário, chaves e permissões.`,
    );
  }
  if (r.status === 429) {
    throw new ErroErp(
      `Limite de requisições do ${nome} atingido. A próxima tentativa é automática em 30 minutos.`,
    );
  }
  if (r.status === 404) {
    throw new ErroErp(
      `O ${nome} não encontrou o recurso (HTTP 404)${detalhe}. Confira o endereço da API.`,
    );
  }
  throw new ErroErp(`O ${nome} respondeu HTTP ${r.status}${detalhe}`);
}
