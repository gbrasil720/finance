import { expect, it } from "vitest";
import { budget, compare, spread, sum } from "./model";

it("rolls up dotted codes once and replaces edited cells", () => {
  const contas = ["4", "4.1", "4.1.02", "4.10"].map((id) => ({
    id,
    codigo: id,
    nome: id,
    ativo: true,
  }));
  const item = { contaId: "4.1.02", mes: 2, valor: 100 };
  const { rows, total } = budget(
    { contas, orcado: [item], realizado: [item, { ...item, contaId: "4.10" }] },
    [{ ...item, valor: 125 }],
  );
  expect(rows.map((r) => [r.parent, r.plan[1], r.actual[1]])).toEqual([
    [true, 125, 200],
    [true, 125, 100],
    [false, 125, 100],
    [false, 0, 100],
  ]);
  expect(sum(total.actual)).toBe(200);
});
it("compares through the chosen month and reverses revenue severity", () => {
  const row = { codigo: "1.2", plan: [100, 100, 300], actual: [20, 120, 500] };
  expect(compare(row, 2, true)).toMatchObject({
    delta: -60,
    pct: -30,
    tone: "bad",
  });
  expect(compare(row, 2, false).tone).toBe("good");
  expect(compare({ ...row, codigo: "4" }, 2, false).tone).toBe("bad");
  expect(compare({ ...row, plan: [0] }, 1, false).pct).toBeNull();
});
it("preserves residual cents", () => {
  expect(sum(spread(10001))).toBe(10001);
  expect(spread(1)[0]).toBe(1);
});
