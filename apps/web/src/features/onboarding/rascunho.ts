import type { PlanoId } from "@gestor-financeiro/auth/planos";
import type {
  Categoria,
  ContaPrevista,
} from "@gestor-financeiro/auth/primeiros-passos";
import {
  nomesCategoria,
  somarDias,
} from "@gestor-financeiro/auth/primeiros-passos";

export const telas = [
  "boas-vindas",
  "empresa",
  "saldo",
  "contas",
  "projecao",
  "planos",
  "pausa",
] as const;
export type Tela = (typeof telas)[number];
/** The stepper's five steps, in order. */
export const etapas = [
  "empresa",
  "saldo",
  "contas",
  "projecao",
  "planos",
] as const;
/** Position after the company step: empresa −1, saldo 0 … planos 3; −2 off the stepper. */
export const passo = (t: Tela) =>
  etapas.indexOf(t as (typeof etapas)[number]) - 1;

/** The company as looked up or typed, before it is created. "" = unknown. */
export type DadosEmpresa = {
  razaoSocial: string;
  nomeFantasia: string;
  regime: string;
  porte: string;
  cnae: string;
  atividade: string;
  logradouro: string;
  numero: string;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  codigoMunicipio: string;
  /** yyyy-mm-dd */
  abertura: string;
  situacao: string;
};

/**
 * A partner from the lookup's QSA, in its order there. No CPF digits: the
 * server checks them against its own copy.
 */
export type SocioRascunho = {
  nome: string;
  qualificacao: string;
  tipo: "pf" | "pj" | "estrangeiro";
};

/** A bill in the simulation; `manual` once the person typed its value or day. */
export type Linha = ContaPrevista & { manual: boolean };

export const semDados = (): DadosEmpresa => ({
  razaoSocial: "",
  nomeFantasia: "",
  regime: "",
  porte: "",
  cnae: "",
  atividade: "",
  logradouro: "",
  numero: "",
  bairro: "",
  municipio: "",
  uf: "",
  cep: "",
  codigoMunicipio: "",
  abertura: "",
  situacao: "",
});

/** Everything typed so far, kept in this browser to resume where one left. */
export type Rascunho = {
  tela: Tela;
  retomar: Tela;
  /** Furthest step reached, counted as `passo`. */
  max: number;
  /** CNPJ digits typed in the company step ("" = none). */
  cnpj: string;
  /** The company to create, once looked up or typed. */
  dados: DadosEmpresa | null;
  /** The lookup's partners; [] typed by hand, without CNPJ or QSA. */
  socios: SocioRascunho[];
  /** The band was picked from the company's size and CNAE, not by the person. */
  sugerida: boolean;
  saldo: number;
  informado: boolean;
  faixa: number | null;
  semeado: boolean;
  linhas: Linha[];
  edicoes: Partial<Record<Categoria, Linha>>;
  dias: 30 | 60;
  /** Consent: save the balance and bills as the company's own forecast. */
  usar: boolean;
  plano: PlanoId | null;
};

export const novo = (): Rascunho => ({
  tela: "boas-vindas",
  retomar: "saldo",
  max: 0,
  cnpj: "",
  dados: null,
  socios: [],
  sugerida: false,
  saldo: 0,
  informado: false,
  faixa: null,
  semeado: false,
  linhas: [],
  edicoes: {},
  dias: 30,
  usar: true,
  plano: null,
});

/** Per company; before the company exists, per person (`u:<user id>`). */
const chave = (id: string) => `konto:primeiros-passos:${id}`;

const conhecida = (l: Linha) => nomesCategoria.includes(l?.nome);

/** The saved draft; anything unreadable (an older shape, no storage) starts over. */
export function carregar(orgId: string): Rascunho {
  try {
    const salvo = JSON.parse(localStorage.getItem(chave(orgId)) ?? "null");
    // A draft from the removed example mode holds made-up values: start over.
    if (!salvo || typeof salvo !== "object" || salvo.exemplo) return novo();
    delete salvo.exemplo;
    delete salvo.meus;
    const r = { ...novo(), ...salvo } as Rascunho;
    r.cnpj = typeof r.cnpj === "string" ? r.cnpj.slice(0, 14) : "";
    r.dados =
      r.dados && typeof r.dados === "object"
        ? (Object.fromEntries(
            Object.keys(semDados()).map((k) => {
              const v = (r.dados as Record<string, unknown>)[k];
              return [k, typeof v === "string" ? v : ""];
            }),
          ) as DadosEmpresa)
        : null;
    r.socios = Array.isArray(r.socios)
      ? r.socios
          .filter(
            (x) =>
              x &&
              typeof x.nome === "string" &&
              ["pf", "pj", "estrangeiro"].includes(x.tipo),
          )
          .map((x) => ({
            nome: x.nome,
            qualificacao:
              typeof x.qualificacao === "string" ? x.qualificacao : "",
            tipo: x.tipo,
          }))
      : [];
    // A category renamed or removed since the draft was saved drops out.
    r.linhas = Array.isArray(r.linhas) ? r.linhas.filter(conhecida) : [];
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
