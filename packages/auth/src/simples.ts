// Client-safe DAS calculation (Simples Nacional and MEI), from NF-e revenue.

import { type ClasseItem, classeCfop } from "./fiscal";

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
  // Month (YYYY-MM) that folha12 and rbt12Ajuste refer to: they count only
  // for it and the month after, then must be informed again.
  referencia: string | null;
  atividadeMei: AtividadeMei;
};

export const configPadrao: ConfigSimples = {
  anexo: 1,
  anexoServico: null,
  fatorR: false,
  folha12: null,
  rbt12Ajuste: 0,
  referencia: null,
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

// Repartição dos tributos por faixa (LC 123, Anexos I a V, LC 155/2016), in %.
// Faixa 6 has no ICMS/ISS: above the sublimit they are paid outside the DAS.
type Tributo =
  | "irpj"
  | "csll"
  | "cofins"
  | "pis"
  | "cpp"
  | "ipi"
  | "icms"
  | "iss";
const reparticao = (
  ordem: Tributo[],
  faixas: number[][],
): Partial<Record<Tributo, number>>[] =>
  faixas.map((f) => Object.fromEntries(ordem.map((t, i) => [t, f[i] ?? 0])));
const FEDERAIS: Tributo[] = ["irpj", "csll", "cofins", "pis", "cpp"];
const REPARTICAO: Record<Anexo, Partial<Record<Tributo, number>>[]> = {
  1: reparticao(
    [...FEDERAIS, "icms"],
    [
      [5.5, 3.5, 12.74, 2.76, 41.5, 34],
      [5.5, 3.5, 12.74, 2.76, 41.5, 34],
      [5.5, 3.5, 12.74, 2.76, 42, 33.5],
      [5.5, 3.5, 12.74, 2.76, 42, 33.5],
      [5.5, 3.5, 12.74, 2.76, 42, 33.5],
      [13.5, 10, 28.27, 6.13, 42.1, 0],
    ],
  ),
  2: reparticao(
    [...FEDERAIS, "ipi", "icms"],
    [
      [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
      [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
      [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
      [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
      [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
      [8.5, 7.5, 20.96, 4.54, 23.5, 35, 0],
    ],
  ),
  3: reparticao(
    [...FEDERAIS, "iss"],
    [
      [4, 3.5, 12.82, 2.78, 43.4, 33.5],
      [4, 3.5, 14.05, 3.05, 43.4, 32],
      [4, 3.5, 13.64, 2.96, 43.4, 32.5],
      [4, 3.5, 13.64, 2.96, 43.4, 32.5],
      [4, 3.5, 12.82, 2.78, 43.4, 33.5],
      [35, 15, 16.03, 3.47, 30.5, 0],
    ],
  ),
  4: reparticao(
    ["irpj", "csll", "cofins", "pis", "iss"],
    [
      [18.8, 15.2, 17.67, 3.83, 44.5],
      [19.8, 15.2, 20.55, 4.45, 40],
      [20.8, 15.2, 19.73, 4.27, 40],
      [17.8, 19.2, 18.9, 4.1, 40],
      [18.8, 19.2, 18.08, 3.92, 40],
      [53.5, 21.5, 20.55, 4.45, 0],
    ],
  ),
  5: reparticao(
    [...FEDERAIS, "iss"],
    [
      [25, 15, 14.1, 3.05, 28.85, 14],
      [23, 15, 14.1, 3.05, 27.85, 17],
      [24, 15, 14.92, 3.23, 23.85, 19],
      [21, 15, 15.74, 3.41, 23.85, 21],
      [23, 12.5, 14.1, 3.05, 23.85, 23.5],
      [35, 15.5, 16.44, 3.56, 29.5, 0],
    ],
  ),
};

/** Share (0..1) of the given taxes in the DAS of an anexo's band. */
export function parteDe(anexo: Anexo, faixa: number, tributos: Tributo[]) {
  const r = REPARTICAO[anexo][faixa - 1];
  return r ? tributos.reduce((s, t) => s + (r[t] ?? 0), 0) / 100 : 0;
}

/**
 * Kinds of revenue that the DAS treats apart, and the taxes that leave the
 * DAS for each (art. 18 §4º-A): ICMS for goods resold as substituído
 * (CFOP x405), and PIS, COFINS, ICMS, IPI and ISS for exports (CFOP 7xxx).
 * ponytail: the substituto (x401-x403) still pays its own ICMS in the DAS,
 * so only x405 leaves the ICMS out.
 */
export const tiposReceita = {
  mercadoria: { rotulo: "Mercadorias", servico: false, fora: [] },
  mercadoriaSt: {
    rotulo: "Mercadorias com ICMS-ST",
    servico: false,
    fora: ["icms"],
  },
  exportacao: {
    rotulo: "Exportação de mercadorias",
    servico: false,
    fora: ["pis", "cofins", "icms", "ipi"],
  },
  servico: { rotulo: "Serviços", servico: true, fora: [] },
  servicoExportacao: {
    rotulo: "Exportação de serviços",
    servico: true,
    fora: ["pis", "cofins", "iss"],
  },
  // CT-e issued (CFOP x351-x360): see the transporte rule in apurarSimples.
  transporte: {
    rotulo: "Transporte de cargas (CT-e)",
    servico: true,
    fora: [],
  },
} as const satisfies Record<
  string,
  { rotulo: string; servico: boolean; fora: Tributo[] }
>;
export type TipoReceita = keyof typeof tiposReceita;

/** Revenue of the month by kind (see tiposReceita), in centavos. */
export type ReceitaMes = { mes: string } & Partial<Record<TipoReceita, number>>;

function tipoDe(cfop: string): TipoReceita {
  const op = Number(cfop.slice(1));
  if (op >= 351 && op <= 360) return "transporte";
  const servico = cfop.slice(1) === "933";
  if (cfop.startsWith("7")) return servico ? "servicoExportacao" : "exportacao";
  if (servico) return "servico";
  return cfop.slice(1) === "405" ? "mercadoriaSt" : "mercadoria";
}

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
    classe?: ClasseItem | null; // accountant's override; null = by CFOP
  }[],
) {
  const meses = new Map<string, ReceitaMes>();
  for (const l of linhas) {
    const m = meses.get(l.mes) ?? { mes: l.mes };
    const classe = l.classe ?? classeCfop(l.cfop, l.lado);
    if (l.lado === "saida" && classe === "receita") {
      const t = tipoDe(l.cfop);
      m[t] = (m[t] ?? 0) + l.valor;
    }
    if (l.lado === "entrada" && classe === "devolucao") {
      m.mercadoria = (m.mercadoria ?? 0) - l.valor;
    }
    meses.set(l.mes, m);
  }
  return [...meses.values()];
}

const tipos = Object.keys(tiposReceita) as TipoReceita[];
const total = (r?: ReceitaMes) =>
  r ? tipos.reduce((s, t) => s + Math.max(0, r[t] ?? 0), 0) : 0;

const somaMeses = (mes: string, n: number) => {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
};
const mesesAntes = (mes: string, n: number) =>
  Array.from({ length: n }, (_, i) => somaMeses(mes, -1 - i));
const mmaaaa = (mes: string) => `${mes.slice(5)}/${mes.slice(0, 4)}`;

/** DAS of the month for a Simples Nacional company. */
export function apurarSimples(
  config: ConfigSimples,
  receitas: ReceitaMes[],
  mes: string,
) {
  const avisos: string[] = [];
  const por = new Map(receitas.map((r) => [r.mes, r]));
  const atual = por.get(mes) ?? { mes };
  const receitaMes = total(atual);
  const janela = mesesAntes(mes, 12);
  const rbt12Notas = janela.reduce((s, m) => s + total(por.get(m)), 0);

  // Folha and adjustment are informed for one month: they count only for it
  // and the month after, so an old value never leaks into later months.
  const ref = config.referencia;
  const vale = ref !== null && (mes === ref || mes === somaMeses(ref, 1));
  const informados = config.folha12 !== null || config.rbt12Ajuste > 0;
  if (informados && !vale) {
    avisos.push(
      `Folha e ajuste da RBT12 foram informados para ${ref ? mmaaaa(ref) : "outra competência"} e não valem em ${mmaaaa(mes)}: atualize a configuração do DAS.`,
    );
  }
  const folha12 = vale ? config.folha12 : null;
  const rbt12Ajuste = vale ? config.rbt12Ajuste : 0;

  let rbt12 = rbt12Notas + rbt12Ajuste;
  // art. 18 §2º: with less than 12 months of activity, the RBT12 is the
  // average of the months before × 12 (the month's revenue × 12 in the first).
  const inicio = receitas
    .filter((r) => total(r) > 0 && r.mes <= mes)
    .map((r) => r.mes)
    .sort()[0];
  if (rbt12Ajuste === 0 && inicio && inicio > (janela.at(-1) as string)) {
    const meses = janela.filter((m) => m >= inicio).length;
    rbt12 = meses ? Math.round((rbt12Notas / meses) * 12) : receitaMes * 12;
    avisos.push(
      meses
        ? `Menos de 12 meses de atividade: RBT12 proporcional (média de ${meses} ${meses === 1 ? "mês" : "meses"} × 12).`
        : "Primeiro mês de atividade: RBT12 = receita do mês × 12.",
    );
  }

  const fatorR = folha12 !== null && rbt12 > 0 ? folha12 / rbt12 : null;
  const resolve = (anexo: Anexo): Anexo => {
    if (!config.fatorR || (anexo !== 3 && anexo !== 5)) return anexo;
    // Without the payroll, the conservative choice is the anexo V.
    return fatorR !== null && fatorR >= FATOR_R ? 3 : 5;
  };
  if (config.fatorR && folha12 === null) {
    avisos.push(
      "Informe a folha dos 12 meses: sem ela o Fator R usa o anexo V.",
    );
  }
  // art. 19 e 20: above the sublimit, ICMS and ISS leave the DAS. Faixa 6 of
  // the repartição already has no ICMS/ISS share, so this is a safety net.
  const sublimite = rbt12 > SUBLIMITE;
  // ponytail: the 5% cap of the ISS share (faixa 5, anexos III a V) is not
  // applied; the share goes as in the table.
  const parcelas = tipos.flatMap((tipo) => {
    const receita = Math.max(0, atual[tipo] ?? 0);
    if (!receita) return [];
    const t = tiposReceita[tipo];
    const frete = tipo === "transporte";
    const anexo = frete
      ? 3
      : resolve(
          t.servico ? (config.anexoServico ?? config.anexo) : config.anexo,
        );
    const a = aliquota(anexo, rbt12);
    const fora: Tributo[] = [...t.fora];
    if (sublimite || frete) fora.push("icms", "iss");
    const excluida = parteDe(anexo, a.faixa, [...new Set(fora)]);
    let efetiva = a.efetiva * (1 - excluida);
    // art. 18 §5º-E: intermunicipal and interstate freight goes in the anexo
    // III without its ISS share, plus the ICMS share of the anexo I.
    // ponytail: every CT-e is taken as ICMS freight; municipal transport
    // (ISS) on a CT-e would need the anexo III as is.
    if (frete) {
      const i = aliquota(1, rbt12);
      efetiva += sublimite ? 0 : i.efetiva * parteDe(1, i.faixa, ["icms"]);
    }
    return [
      {
        tipo,
        rotulo: t.rotulo,
        anexo,
        receita,
        faixa: a.faixa,
        nominal: a.nominal,
        deducao: a.deducao,
        efetivaCheia: a.efetiva,
        excluida, // share of the band's DAS that is paid outside it
        efetiva,
        valor: Math.round(receita * efetiva),
      },
    ];
  });
  if (parcelas.some((p) => p.anexo === 4)) {
    avisos.push(
      "Anexo IV: a contribuição previdenciária patronal (CPP) é paga fora do DAS.",
    );
  }
  if (rbt12 > LIMITE_SIMPLES) {
    avisos.push(
      "RBT12 acima de R$ 4,8 milhões: a empresa deve sair do Simples Nacional.",
    );
  } else if (sublimite) {
    avisos.push(
      "RBT12 acima do sublimite de R$ 3,6 milhões: ICMS e ISS ficam fora do DAS e são recolhidos à parte.",
    );
  }
  return {
    tipo: "simples" as const,
    receitaMes,
    rbt12Notas,
    rbt12Ajuste,
    rbt12,
    fatorR,
    parcelas,
    valor: parcelas.reduce((s, p) => s + p.valor, 0),
    avisos,
    bloqueio: null as string | null,
  };
}

// art. 18-A §3º V: INSS (5% do salário mínimo) + R$ 1 de ICMS e/ou R$ 5 de ISS.
// ponytail: minimum wage by year in code; add the new year each January
// (without it the DAS-MEI is not launched).
const SALARIO_MINIMO: Record<number, number> = { 2025: 151_800, 2026: 162_100 };
const LIMITE_MEI = 8_100_000; // art. 18-A §1º

/** Fixed DAS-MEI of the month and the year's revenue against the limit. */
export function apurarMei(
  atividade: AtividadeMei,
  receitas: ReceitaMes[],
  mes: string,
) {
  const ano = Number(mes.slice(0, 4));
  const salario = SALARIO_MINIMO[ano];
  const inss = salario ? Math.round(salario * 0.05) : 0;
  const icms = atividade === "servico" ? 0 : 100;
  const iss = atividade === "comercio" ? 0 : 500;
  const receitaAno = receitas
    .filter((r) => r.mes.startsWith(`${ano}-`) && r.mes <= mes)
    .reduce((s, r) => s + total(r), 0);
  const avisos: string[] = [];
  const bloqueio = salario
    ? null
    : `Salário mínimo de ${ano} não cadastrado: o valor do DAS-MEI não pode ser calculado.`;
  if (bloqueio) avisos.push(bloqueio);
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
    bloqueio,
  };
}

/** DAS due date: day 20 of the next month (LC 123 art. 21 III). */
export function vencimentoDas(mes: string) {
  const [a = 0, m = 0] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m, 20)).toISOString().slice(0, 10);
}
