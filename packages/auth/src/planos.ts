// Client-safe: the web app shows the same plans and limits.

export type Recurso =
  | "conciliacao"
  | "orcamento"
  | "dre"
  | "aprovacao"
  | "google"
  | "api"
  // Add-on bought on top of any plan (assinatura.fiscal); not in `tudo`.
  | "fiscal";
const tudo: Recurso[] = [
  "conciliacao",
  "orcamento",
  "dre",
  "aprovacao",
  "google",
  "api",
];

export const planos = {
  essencial: {
    nome: "Essencial",
    preco: 9900,
    usuarios: 2,
    contas: 2,
    recursos: [] as Recurso[],
  },
  profissional: {
    nome: "Profissional",
    preco: 24900,
    usuarios: 10,
    contas: 10,
    recursos: tudo.filter((r) => r !== "google" && r !== "api"),
  },
  empresarial: {
    nome: "Empresarial",
    preco: 54900,
    usuarios: Number.POSITIVE_INFINITY,
    contas: Number.POSITIVE_INFINITY,
    recursos: tudo,
  },
};
export type PlanoId = keyof typeof planos;

/** Fiscal add-on, bought on top of a paid plan. Price is illustrative. */
export const addonFiscal = { nome: "Fiscal e tributário", preco: 19900 };
export const planoIds = Object.keys(planos) as PlanoId[];

export const TESTE_DIAS = 14;
const DIA = 86_400_000;

export type Assinatura = {
  plano: string;
  status: string;
  periodoAte: Date | null;
  fiscal?: boolean;
  fiscalAte?: Date | null;
} | null;

/**
 * What a company may do now. With no subscription it is on a free trial
 * of every feature for TESTE_DIAS after creation; afterwards, or once the
 * subscription is cancelled (retries exhausted, or past its paid period), it
 * turns read-only.
 */
export function situacao(a: Assinatura, criadaEm: Date, agora = new Date()) {
  if (!a) {
    const ate = new Date(criadaEm.getTime() + TESTE_DIAS * DIA);
    return {
      plano: null,
      status: ate > agora ? ("teste" as const) : ("expirada" as const),
      ate,
      bloqueada: ate <= agora,
      ...planos.empresarial,
      recursos: [...tudo, "fiscal"] as Recurso[],
      nome: "Teste grátis",
    };
  }
  const plano = planos[a.plano as PlanoId] ?? planos.essencial;
  const vigente =
    // A failed charge keeps working while AbacatePay retries it.
    a.status === "ativa" ||
    a.status === "inadimplente" ||
    (a.status === "cancelada" && !!a.periodoAte && a.periodoAte > agora);
  return {
    ...plano,
    // The add-on works while active, or until the end of a cancelled month.
    recursos:
      a.fiscal || (a.fiscalAte && a.fiscalAte > agora)
        ? [...plano.recursos, "fiscal" as const]
        : plano.recursos,
    plano: a.plano as PlanoId,
    status: a.status as "ativa" | "cancelada" | "inadimplente",
    ate: a.periodoAte,
    bloqueada: !vigente,
  };
}
export type Situacao = ReturnType<typeof situacao>;
