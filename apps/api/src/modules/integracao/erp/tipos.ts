import { createHash } from "node:crypto";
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
  /** descricao is a placeholder: a título already in Konto keeps its own. */
  descricaoProvisoria?: boolean;
  valor: number;
  vencimento: string;
  competencia?: string;
  pessoa?: string;
  documento?: string;
  situacao: "aberto" | "pago" | "cancelado";
  /** The ERP's category name: matched by name to Konto's plano de contas. */
  categoria?: string;
  /** The ERP's cost centre name: created in Konto when missing. */
  centroCusto?: string;
};

/**
 * A payment made in Konto, going back to the ERP. valor is the gross amount
 * (withholdings added back): the ERP knows the título by its gross value.
 * codigo is our stable idempotency code for this payment (20 characters).
 */
export type Baixa = {
  codigo: string;
  externoId: string;
  natureza: Natureza;
  valor: number;
  data: string;
};

/**
 * The ERP's own id inside a título's externoId, checked against what the
 * connector itself writes (`erp:tipo:123`, the tipo matching the natureza)
 * before it goes into a URL or a payload. `numero`: the ERP takes it as a
 * JSON number, so it must be a safe integer.
 */
export function idNoErp(
  b: Baixa,
  erp: string,
  tipo: Record<Natureza, string>,
  { numero = false } = {},
) {
  const m = /^([a-z]+):([a-z]+):(\d{1,19})$/.exec(b.externoId);
  const id = m?.[3];
  if (
    !id ||
    m[1] !== erp ||
    m[2] !== tipo[b.natureza] ||
    (numero && !Number.isSafeInteger(Number(id)))
  ) {
    throw new ErroErp(
      `O título ${b.externoId.slice(0, 60)} não tem um id válido deste ERP: a baixa não foi enviada.`,
    );
  }
  return id;
}

/** A payment already in the ERP, to undo. */
export type BaixaEnviada = Baixa & { baixaId: string | null };

export type Importacao = {
  pessoas: PessoaErp[];
  titulos: TituloErp[];
  // Lists cut at MAX_PAGINAS (shown as "último erro").
  truncados: string[];
  /** Authorized NF-e XML (procNFe) and cancellation events, as issued. */
  notas?: string[];
  /** Access keys of NF-e the ERP reports cancelled (no event XML). */
  canceladas?: string[];
  /** Data left out without failing the sync (a missing scope, say). */
  avisos?: string[];
};

/** What a sync asks for besides cadastros and títulos. */
export type Pedido = {
  /** The company has the fiscal add-on: bring NF-e XML too. */
  notas: boolean;
  /** Títulos Konto needs nothing more about (categorized, settled). */
  pular?: Set<string>;
  /** NF-e keys already in Konto: their XML is not fetched again. */
  chaves?: Set<string>;
};

export type Adaptador = {
  /** Checks the credentials with one cheap call; returns a short note. */
  testar(): Promise<string>;
  importar(pedido?: Pedido): Promise<Importacao>;
  /** Absent when the ERP (or this company's setup) takes no payments back. */
  baixar?: (b: Baixa) => Promise<{ baixaId: string | null }>;
  /** Undoes a payment sent before. Absent: the ERP has no API for it. */
  estornar?: (b: BaixaEnviada) => Promise<void>;
  /**
   * Whether a payment with this codigo reached the ERP (after a send that
   * got no answer). Absent and not `idempotente`: it cannot be known.
   */
  procurar?: (b: Baixa) => Promise<string | null>;
  /** The ERP refuses a second payment with the same codigo. */
  idempotente?: boolean;
  /**
   * Whether this ERP account itself sent SEFAZ a NF-e issued by `cnpj`
   * (saída, production, authorized, not cancelled): it confirms the company.
   * Only where the API tells notes the ERP sent from notes whose XML was
   * imported (any customer holds those). Absent otherwise: fail closed. The
   * CNPJ typed in the account proves nothing.
   */
  emitiuNota?: (cnpj: string) => Promise<boolean>;
};

/**
 * A message the company can act on (shown as "último erro"). `codigo` is a
 * fixed reason for places that cannot carry free text (the OAuth redirect).
 */
export class ErroErp extends Error {
  constructor(
    message: string,
    readonly codigo?: string,
    /**
     * The answer does not prove the ERP refused it (5xx, gateway timeout):
     * the request may have landed, so it is never sent blind again.
     */
    readonly incerto = false,
  ) {
    super(message);
  }
}

/** The ERP's base URL as requests use it (and accounts are told apart by). */
export const semBarra = (url: string) => url.replace(/\/+$/, "");

// Lists stop here: a sync never pages forever through a huge account.
export const MAX_PAGINAS = 50;
// ponytail: NF-e XML downloads per sync (one request each), so a busy
// quarter never outlasts the lease; the rest come in the next syncs, as
// notes Konto already has are skipped.
export const MAX_NFE = 100;

/** Optional data's error as a warning line: never fails the sync. */
export const motivo = (e: unknown) =>
  e instanceof ErroErp ? e.message : "falha de comunicação";

/** 20 characters (Omie's codigo_baixa_integracao), stable per marker. */
export const codigoBaixa = (marcaId: string) =>
  `K${createHash("sha256").update(marcaId).digest("hex").slice(0, 19)}`;

/** Pages a list until `proxima` says stop or MAX_PAGINAS; reports a cut. */
export async function paginar<T>(
  nome: string,
  truncados: string[],
  pagina: (n: number) => Promise<{ itens: T[]; proxima: boolean }>,
  max = MAX_PAGINAS,
) {
  const todos: T[] = [];
  for (let n = 1; ; n++) {
    const r = await pagina(n);
    todos.push(...r.itens);
    if (!r.proxima) return todos;
    if (n >= max) {
      truncados.push(nome);
      return todos;
    }
  }
}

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

/**
 * Keeps an ERP key inside externoId's alphabet ([\w.:-]), one to one: any
 * other character (and "_" and "-" themselves) becomes _<hex>_, so SAP's
 * "A@B" and "A_B", or parts "a-b"+"c" and "a"+"b-c", stay apart.
 */
export const chave = (...partes: unknown[]) =>
  partes
    .map((p) =>
      String(p ?? "")
        .trim()
        .replace(
          /[^A-Za-z0-9.]/gu,
          (c) => `_${(c.codePointAt(0) as number).toString(16)}_`,
        ),
    )
    .join("-");

/**
 * A 2xx with nothing in it (empty body, `{}`, a shape that is not the
 * documented one) proves nothing: the payment or reversal it answers may
 * or may not be in the ERP, so it is taken as no answer at all.
 */
export function vazio(corpo: unknown, nome: string): never | undefined {
  if (!corpo || typeof corpo !== "object" || !Object.keys(corpo).length) {
    throw new ErroErp(
      `O ${nome} respondeu sem conteúdo: não dá para saber se a operação foi feita.`,
      undefined,
      true,
    );
  }
  return undefined;
}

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
      // Not a refusal: a payment may have gone through behind it.
      throw new ErroErp(
        `O ${nome} respondeu algo que não é JSON. Confira o endereço informado.`,
        undefined,
        true,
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
      `Limite de requisições do ${nome} atingido. A próxima sincronização tenta de novo.`,
    );
  }
  if (r.status === 404) {
    throw new ErroErp(
      `O ${nome} não encontrou o recurso (HTTP 404)${detalhe}. Confira o endereço da API.`,
    );
  }
  throw new ErroErp(
    `O ${nome} respondeu HTTP ${r.status}${detalhe}`,
    undefined,
    r.status >= 500 || r.status === 408,
  );
}
