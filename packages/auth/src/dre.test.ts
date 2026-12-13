import { describe, expect, test } from "vitest";
import { dre, margens, pct } from "./dre";

describe("dre", () => {
  test("subtotals follow the plan groups and margins use receita líquida", () => {
    const d = dre([
      { codigo: "1.1", valor: 100_000 },
      { codigo: "1.2", valor: 20_000 },
      { codigo: "2.1", valor: -20_000 },
      { codigo: "3.1", valor: -40_000 },
      { codigo: "4.1.01", valor: -30_000 },
      { codigo: "4.2.01", valor: 5_000 }, // reembolso recebido
      { codigo: "5.1.01", valor: 2_000 },
      { codigo: "5.2.01", valor: -7_000 },
      { codigo: "6.1", valor: -3_000 },
      { codigo: "9", valor: 1 },
    ]);
    expect(d).toEqual({
      receitaBruta: 120_000,
      deducoes: -20_000,
      receitaLiquida: 100_000,
      custos: -40_000,
      lucroBruto: 60_000,
      despesas: -25_000,
      ebitda: 35_000,
      financeiro: -5_000,
      lair: 30_000,
      impostos: -3_000,
      lucroLiquido: 27_000,
    });
    expect(margens(d)).toEqual({ bruta: 60, ebitda: 35, liquida: 27 });
    expect(pct(1, 0)).toBeNull();
  });
});
