import type { PlanoId } from "@gestor-financeiro/auth/planos";
import type {
  Categoria,
  ContaPrevista,
} from "@gestor-financeiro/auth/primeiros-passos";
import {
  nomesCategoria,
  somarDias,
} from "@gestor-financeiro/auth/primeiros-passos";

export type Tela =
  | "boas-vindas"
  | "saldo"
  | "contas"
  | "projecao"
  | "planos"
  | "pausa";
/** The stepper's four steps, in order. */
export const etapas = ["saldo", "contas", "projecao", "planos"] as const;

/** A bill in the simulation; `manual` once the person typed its value or day. */
export type Linha = ContaPrevista & { manual: boolean };

/** Everything typed so far, kept in this browser to resume where one left. */
export type Rascunho = {
  tela: Tela;
  retomar: Tela;
  max: number;
  saldo: number;
  informado: boolean;
  faixa: number | null;
  semeado: boolean;
  linhas: Linha[];
  edicoes: Partial<Record<Categoria, Linha>>;
  dias: 30 | 60;
  exemplo: boolean;
  /** Consent: save the balance and bills as the company's own forecast. */
  usar: boolean;
  plano: PlanoId | null;
  /** The person's own values, set aside while the example is on. */
  meus?: Pick<
    Rascunho,
    "saldo" | "informado" | "faixa" | "semeado" | "linhas" | "edicoes"
  >;
};

export const novo = (): Rascunho => ({
  tela: "boas-vindas",
  retomar: "saldo",
  max: 0,
  saldo: 0,
  informado: false,
  faixa: null,
  semeado: false,
  linhas: [],
  edicoes: {},
  dias: 30,
  exemplo: false,
  usar: true,
  plano: null,
});

const chave = (orgId: string) => `konto:primeiros-passos:${orgId}`;

const conhecida = (l: Linha) => nomesCategoria.includes(l?.nome);

/** The saved draft; anything unreadable (an older shape, no storage) starts over. */
export function carregar(orgId: string): Rascunho {
  try {
    const salvo = JSON.parse(localStorage.getItem(chave(orgId)) ?? "null");
    if (!salvo || typeof salvo !== "object") return novo();
    const r = { ...novo(), ...salvo } as Rascunho;
    // A category renamed or removed since the draft was saved drops out.
    r.linhas = Array.isArray(r.linhas) ? r.linhas.filter(conhecida) : [];
    if (r.meus)
      r.meus.linhas = Array.isArray(r.meus.linhas)
        ? r.meus.linhas.filter(conhecida)
        : [];
    return r;
  } catch {
    return novo();
  }
}
// Storage can be full or blocked (private mode): the draft is a convenience,
// never a reason to break the page.
export function salvar(orgId: string, r: Rascunho) {
  try {
    localStorage.setItem(chave(orgId), JSON.stringify(r));
  } catch {}
}
export function descartar(orgId: string) {
  try {
    localStorage.removeItem(chave(orgId));
  } catch {}
}
/** "Continuar depois": the panel stops sending this browser back. */
export const pausado = (orgId: string) => carregar(orgId).tela === "pausa";

export const dinheiro = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
/** dd/mm, `dias` days after `hoje`. */
export function dataCurta(hoje: string, dias = 0) {
  const d = somarDias(hoje, Math.round(dias));
  return `${d.slice(8, 10)}/${d.slice(5, 7)}`;
}
export const hojeBR = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
