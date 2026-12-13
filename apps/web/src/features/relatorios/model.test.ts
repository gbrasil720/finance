import { expect, it } from "vitest";
import { csv, period, report } from "./model";

const accounts = [
  { id: "a", codigo: "1.1", nome: "Vendas" },
  { id: "b", codigo: "4.2", nome: 'Taxas; "PIX"' },
];
const entry = (
  mes: string,
  valor: number,
  centroCustoId: string | null = null,
) => ({ mes, valor, centroCustoId, contaId: valor < 0 ? "b" : "a" });
const rows = [
  entry("2025-12", -200),
  entry("2026-01", 1000),
  entry("2026-01", -300),
  entry("2026-01", -100, "x"),
];
const range = period(2026, 1, false);
it("compares January to December and ranks expenses", () => {
  const data = report(
    range,
    rows,
    accounts,
    [{ id: "x", nome: "Loja" }],
    "all",
  );
  expect(data.lines.find((l) => l.id === "despesas")).toMatchObject({
    previous: -200,
    current: -400,
    av: -40,
    change: 100,
  });
  expect(data.centers.map((c) => [c.name, c.share])).toEqual([
    ["Sem centro", 75],
    ["Loja", 25],
  ]);
  expect(data.margins.liquida).toBe(60);
  expect(report(range, rows, accounts, [], "none").d.lucroLiquido).toBe(700);
  expect(report(range, rows, accounts, [], "y").empty).toBe(true);
});
it("compares equivalent YTD periods, skipping intervening months", () => {
  const data = report(
    period(2026, 2, true),
    [...rows, entry("2025-02", -50), entry("2026-02", -20)],
    accounts,
    [],
    "all",
  );
  expect(data.lines.at(-1)).toMatchObject({ current: 580, previous: -50 });
});
it("exports details and localized decimals", () => {
  const data = report(range, rows, accounts, [], "all");
  expect(csv(data)).toMatch(/^\uFEFF"DRE gerencial";/);
  expect(csv(data)).toContain('"4.2 · Taxas; ""PIX""";"-4,00"');
});
it("nets refunds in rankings and keeps a previous-only comparison", () => {
  const refund = {
    mes: "2026-01",
    valor: 400,
    centroCustoId: "x",
    contaId: "b",
  };
  const data = report(range, [...rows, refund], accounts, [], "all");
  expect(data.centers.map((c) => [c.name, c.value])).toEqual([
    ["Sem centro", 300],
  ]);
  const old = report(
    range,
    [entry("2025-12", -200), { ...refund, mes: "2025-12", contaId: null }],
    accounts,
    [],
    "all",
  );
  expect(old).toMatchObject({ empty: false, excluded: 1 });
});
