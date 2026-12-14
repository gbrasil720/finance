// Client-safe DAS calculation (Simples Nacional and MEI), from NF-e revenue.

import { classeCfop } from "./fiscal";

export const anexos = [1, 2, 3, 4, 5] as const;
export type Anexo = (typeof anexos)[number];
export const atividadesMei = ["comercio", "servico", "ambos"] as const;
export type AtividadeMei = (typeof atividadesMei)[number];

/** Company setup for the DAS; amounts in centavos. */
export type ConfigSimples = {
  anexo: Anexo; // default: every revenue of the notes
  anexoServico: Anexo | null; // services on the notes (CFOP x933)
  fatorR: boolean; // activity of §5-J/§5-M: anexo III or V by Fator R
  folha12: number | null; // payroll of the 12 months before (art. 18 §24)
  rbt12Ajuste: number; // revenue outside the notes in those 12 months
  atividadeMei: AtividadeMei;
};

export const configPadrao: ConfigSimples = {
  anexo: 1,
  anexoServico: null,
  fatorR: false,
  folha12: null,
  rbt12Ajuste: 0,
  atividadeMei: "comercio",
};

// LC 123/2006, Anexos I a V (redação da LC 155/2016): nominal rate and
// deduction (R$) of each band, up to RBT12 of 180k, 360k, 720k, 1,8M, 3,6M
// and 4,8M.
const LIMITES = [180_000, 360_000, 720_000, 1_800_000, 3_600_000, 4_800_000];
const TABELAS: Record<Anexo, [number, number][]> = {
  1: [
    [4, 0],
    [7.3, 5_940],
    [9.5, 13_860],
    [10.7, 22_500],
    [14.3, 87_300],
    [19, 378_000],
  ],
  2: [
    [4.5, 0],
    [7.8, 5_940],
    [10, 13_860],
    [11.2, 22_500],
    [14.7, 85_500],
    [30, 720_000],
  ],
  3: [
    [6, 0],
    [11.2, 9_360],
    [13.5, 17_640],
    [16, 35_640],
    [21, 125_640],
    [33, 648_000],
  ],
  4: [
    [4.5, 0],
    [9, 8_100],
    [10.2, 12_420],
    [14, 39_780],
    [22, 183_780],
    [33, 828_000],
  ],
  5: [
    [15.5, 0],
    [18, 4_500],
    [19.5, 9_900],
    [20.5, 17_100],
    [23, 62_100],
    [30.5, 540_000],
  ],
};
const SUBLIMITE = 360_000_000; // art. 19 e 20: ICMS/ISS fora do DAS acima disso
const LIMITE_SIMPLES = 480_000_000; // art. 3º II
const FATOR_R = 0.28; // art. 18 §5-J e §5-M

/** Band of RBT12 (centavos) in an anexo, and the effective rate. */
export function aliquota(anexo: Anexo, rbt12: number) {
  const reais = rbt12 / 100;
  const i = LIMITES.findIndex((l) => reais <= l);
  const faixa = (i < 0 ? LIMITES.length - 1 : i) + 1;
  const [nominal, deducao] = TABELAS[anexo][faixa - 1] as [number, number];
  // art. 18 §1º-A: (RBT12 × Aliq − PD) / RBT12
  const efetiva = reais > 0 ? (reais * nominal) / 100 - deducao : 0;
  return {
    faixa,
    nominal: nominal / 100,
    deducao: deducao * 100,
    efetiva: reais > 0 ? efetiva / reais : nominal / 100,
  };
}

/** Revenue of the month by kind: goods and services (CFOP x933). */
export type ReceitaMes = { mes: string; mercadoria: number; servico: number };

/**
 * Net revenue per month from item sums of the valid notes: sales (CFOP
 * classe receita) minus returns of sales, which reduce the goods revenue.
 */
export function receitasPorMes(
  linhas: {
    mes: string;
    lado: "entrada" | "saida";
    cfop: string;
    valor: number;
  }[],
) {
  const meses = new Map<string, ReceitaMes>();
  for (const l of linhas) {
    const m = meses.get(l.mes) ?? { mes: l.mes, mercadoria: 0, servico: 0 };
    const classe = classeCfop(l.cfop, l.lado);
    if (l.lado === "saida" && classe === "receita") {
      if (l.cfop.slice(1) === "933") m.servico += l.valor;
      else m.mercadoria += l.valor;
    }
    if (l.lado === "entrada" && classe === "devolucao") m.mercadoria -= l.valor;
    meses.set(l.mes, m);
  }
  return [...meses.values()];
}

const total = (r?: ReceitaMes) =>
  r ? Math.max(0, r.mercadoria) + Math.max(0, r.servico) : 0;

const mesesAntes = (mes: string, n: number) => {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  return Array.from({ length: n }, (_, i) =>
    new Date(Date.UTC(a, m - 2 - i, 1)).toISOString().slice(0, 7),
  );
};

/** DAS of the month for a Simples Nacional company. */
export function apurarSimples(
  config: ConfigSimples,
  receitas: ReceitaMes[],
  mes: string,
) {
  const por = new Map(receitas.map((r) => [r.mes, r]));
  const atual = por.get(mes) ?? { mes, mercadoria: 0, servico: 0 };
  const receitaMes = total(atual);
  const rbt12Notas = mesesAntes(mes, 12).reduce(
    (s, m) => s + total(por.get(m)),
    0,
  );
  const avisos: string[] = [];
  let rbt12 = rbt12Notas + config.rbt12Ajuste;
  // art. 18 §2º: no first month of activity, the month's revenue × 12.
  // ponytail: months 2 to 12 are not proportionalized; use rbt12Ajuste.
  if (rbt12 === 0) {
    rbt12 = receitaMes * 12;
    if (receitaMes > 0) {
      avisos.push(
        "Sem receita nos 12 meses anteriores: RBT12 = receita do mês × 12 (início de atividade).",
      );
    }
  }
  const fatorR =
    config.folha12 !== null && rbt12 > 0 ? config.folha12 / rbt12 : null;
  const resolve = (anexo: Anexo): Anexo => {
    if (!config.fatorR || (anexo !== 3 && anexo !== 5)) return anexo;
    // Without the payroll, the conservative choice is the anexo V.
    return fatorR !== null && fatorR >= FATOR_R ? 3 : 5;
  };
  if (config.fatorR && config.folha12 === null) {
    avisos.push(
      "Informe a folha dos 12 meses: sem ela o Fator R usa o anexo V.",
    );
  }
  const grupos = new Map<Anexo, number>();
  const soma = (anexo: Anexo, v: number) =>
    v > 0 && grupos.set(anexo, (grupos.get(anexo) ?? 0) + v);
  soma(resolve(config.anexo), Math.max(0, atual.mercadoria));
  soma(
    resolve(config.anexoServico ?? config.anexo),
    Math.max(0, atual.servico),
  );
  const parcelas = [...grupos].map(([anexo, receita]) => {
    const a = aliquota(anexo, rbt12);
    return { anexo, receita, ...a, valor: Math.round(receita * a.efetiva) };
  });
  if (grupos.has(4)) {
    avisos.push(
      "Anexo IV: a contribuição previdenciária patronal (CPP) é paga fora do DAS.",
    );
  }
  if (rbt12 > LIMITE_SIMPLES) {
    avisos.push(
      "RBT12 acima de R$ 4,8 milhões: a empresa deve sair do Simples Nacional.",
    );
  } else if (rbt12 > SUBLIMITE) {
    avisos.push(
      "RBT12 acima do sublimite de R$ 3,6 milhões: ICMS e ISS são recolhidos fora do DAS.",
    );
  }
  return {
    tipo: "simples" as const,
    receitaMes,
    rbt12Notas,
    rbt12Ajuste: config.rbt12Ajuste,
    rbt12,
    fatorR,
    parcelas,
    valor: parcelas.reduce((s, p) => s + p.valor, 0),
    avisos,
  };
}

// art. 18-A §3º V: INSS (5% do salário mínimo) + R$ 1 de ICMS e/ou R$ 5 de ISS.
// ponytail: minimum wage by year in code; add the new year each January.
const SALARIO_MINIMO: Record<number, number> = { 2025: 151_800, 2026: 162_100 };
const LIMITE_MEI = 8_100_000; // art. 18-A §1º

/** Fixed DAS-MEI of the month and the year's revenue against the limit. */
export function apurarMei(
  atividade: AtividadeMei,
  receitas: ReceitaMes[],
  mes: string,
) {
  const ano = Number(mes.slice(0, 4));
  const anos = Object.keys(SALARIO_MINIMO).map(Number);
  const vigente = Math.min(Math.max(ano, Math.min(...anos)), Math.max(...anos));
  const salario = SALARIO_MINIMO[vigente] ?? 0;
  const inss = Math.round(salario * 0.05);
  const icms = atividade === "servico" ? 0 : 100;
  const iss = atividade === "comercio" ? 0 : 500;
  const receitaAno = receitas
    .filter((r) => r.mes.startsWith(`${ano}-`) && r.mes <= mes)
    .reduce((s, r) => s + total(r), 0);
  const avisos: string[] = [];
  // art. 18-A §7º III: up to 20% over the limit, the excess pays in the DAS.
  if (receitaAno > LIMITE_MEI * 1.2) {
    avisos.push(
      "Receita do ano passou 20% do limite do MEI: o desenquadramento retroage a janeiro.",
    );
  } else if (receitaAno > LIMITE_MEI) {
    avisos.push(
      "Receita do ano passou o limite de R$ 81 mil do MEI: o excesso é tributado no Simples.",
    );
  }
  return {
    tipo: "mei" as const,
    atividade,
    inss,
    icms,
    iss,
    valor: inss + icms + iss,
    receitaAno,
    limite: LIMITE_MEI,
    avisos,
  };
}

/** DAS due date: day 20 of the next month (LC 123 art. 21 III). */
export function vencimentoDas(mes: string) {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m, 20)).toISOString().slice(0, 10);
}
