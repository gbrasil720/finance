import { describe, expect, test } from "vitest";
import { formatos, janela, linkLooker, meses, planilha } from "./planilha";

describe("planilha", () => {
  test("monthly DRE tab, flat data tab and Looker link", () => {
    const contas = new Map([
      ["v", { codigo: "1.1", nome: "Vendas" }],
      ["a", { codigo: "4.1", nome: "Aluguel" }],
      ["x", { codigo: "9", nome: "Transferências" }],
    ]);
    const { dre, dados } = planilha(
      [
        { contaId: "v", centroCustoId: "l", mes: "2026-11", valor: 100_000 },
        { contaId: "a", centroCustoId: null, mes: "2026-12", valor: -30_000 },
        { contaId: "x", centroCustoId: null, mes: "2026-12", valor: 5 },
        { contaId: null, centroCustoId: null, mes: "2026-12", valor: 7 },
      ],
      contas,
      new Map([["l", "Loja"]]),
      "2026-11",
      "2026-12",
    );
    expect(dre[0]).toEqual(["DRE gerencial", "2026-11", "2026-12"]);
    expect(dre.find((r) => r[0] === "Lucro líquido")).toEqual([
      "Lucro líquido",
      1000,
      -300,
    ]);
    expect(dados.slice(1)).toEqual([
      ["2026-11-01", "1.1", "Vendas", "Receita bruta", "Loja", 1000],
      [
        "2026-12-01",
        "4.1",
        "Aluguel",
        "Despesas operacionais",
        "Sem centro",
        -300,
      ],
      ["2026-12-01", "9", "Transferências", "Fora da DRE", "Sem centro", 0.05],
      ["2026-12-01", "", "Sem conta", "Fora da DRE", "Sem centro", 0.07],
    ]);
    expect(meses("2025-11", "2026-02")).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
    const url = new URL(linkLooker("abc", "DRE"));
    expect(url.searchParams.get("ds.spreadsheetId")).toBe("abc");
    expect(url.searchParams.get("ds.worksheetId")).toBe("2");
    expect(janela("2026-12")).toEqual({ de: "2025-01", ate: "2026-12" });
    expect(janela("2026-03")).toEqual({ de: "2024-04", ate: "2026-03" });
    expect(meses(janela("2026-12").de, "2026-12")).toHaveLength(24);
    expect(formatos()[1]?.repeatCell?.range).toMatchObject({
      sheetId: 2,
      startColumnIndex: 5,
      endColumnIndex: 6,
    });
  });
});
