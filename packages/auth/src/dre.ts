// DRE gerencial: client-safe. The first level of the plan código picks the line
// (1 receitas, 2 deduções, 3 custos, 4 despesas, 5 financeiro, 6 IR/CSLL).
// Amounts are signed centavos: receivables positive, payables negative.

export type LinhaDre =
  | "receitaBruta"
  | "deducoes"
  | "receitaLiquida"
  | "custos"
  | "lucroBruto"
  | "despesas"
  | "ebitda"
  | "financeiro"
  | "lair"
  | "impostos"
  | "lucroLiquido";

export type Dre = Record<LinhaDre, number>;

const grupos: Record<string, LinhaDre> = {
  "1": "receitaBruta",
  "2": "deducoes",
  "3": "custos",
  "4": "despesas",
  "5": "financeiro",
  "6": "impostos",
};

/** Builds the DRE from signed amounts per plan código. Unknown groups are ignored. */
export function dre(valores: Iterable<{ codigo: string; valor: number }>): Dre {
  const d: Dre = {
    receitaBruta: 0,
    deducoes: 0,
    receitaLiquida: 0,
    custos: 0,
    lucroBruto: 0,
    despesas: 0,
    ebitda: 0,
    financeiro: 0,
    lair: 0,
    impostos: 0,
    lucroLiquido: 0,
  };
  for (const { codigo, valor } of valores) {
    const linha = grupos[codigo.split(".")[0] ?? ""];
    if (linha) d[linha] += valor;
  }
  d.receitaLiquida = d.receitaBruta + d.deducoes;
  d.lucroBruto = d.receitaLiquida + d.custos;
  // ponytail: no D&A accounts in the plan yet, so EBITDA = operating result.
  d.ebitda = d.lucroBruto + d.despesas;
  d.lair = d.ebitda + d.financeiro;
  d.lucroLiquido = d.lair + d.impostos;
  return d;
}

/** Share of a value over a base (AV% or margin); null when the base is zero. */
export const pct = (valor: number, base: number) =>
  base ? (valor / base) * 100 : null;

/** Margins over receita líquida. */
export function margens(d: Dre) {
  return {
    bruta: pct(d.lucroBruto, d.receitaLiquida),
    ebitda: pct(d.ebitda, d.receitaLiquida),
    liquida: pct(d.lucroLiquido, d.receitaLiquida),
  };
}

/** DRE lines in display order with their Portuguese labels. */
export const linhasDre: [LinhaDre, string][] = [
  ["receitaBruta", "Receita bruta"],
  ["deducoes", "Deduções"],
  ["receitaLiquida", "Receita líquida"],
  ["custos", "Custos"],
  ["lucroBruto", "Lucro bruto"],
  ["despesas", "Despesas operacionais"],
  ["ebitda", "EBITDA"],
  ["financeiro", "Resultado financeiro"],
  ["lair", "LAIR"],
  ["impostos", "IR e CSLL"],
  ["lucroLiquido", "Lucro líquido"],
];

/** DRE line label of a plan código, or null when its group is outside the DRE. */
export function grupoDre(codigo: string) {
  const linha = grupos[codigo.split(".")[0] ?? ""];
  return linha ? (linhasDre.find(([l]) => l === linha)?.[1] ?? null) : null;
}
