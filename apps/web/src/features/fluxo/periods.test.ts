import { projetar } from "@gestor-financeiro/auth/fluxo";
import { expect, it } from "vitest";
import { group, shift } from "./periods";

it("agrupa a partir de segunda, soma movimentos e mantém o saldo de fechamento", () => {
  const days = projetar(
    0,
    "2026-02-02",
    [0, 1, 2, 3].map((i) => ({
      data: shift("2026-01-31", i),
      entradasRealizadas: 10,
      saidasRealizadas: 2,
      entradasPrevistas: 6,
      saidasPrevistas: 3,
    })),
  ).dias;
  expect(group(days, "Semanal")).toMatchObject([
    {
      fim: "2026-02-01",
      saldo: 16,
      entradasRealizadas: 20,
      saidasRealizadas: 4,
    },
    {
      data: "2026-02-02",
      saldo: 30,
      entradasPrevistas: 12,
      saidasPrevistas: 6,
    },
  ]);
  expect(group(days, "Mensal").map((r) => r.saldo)).toEqual([8, 30]);
  expect(group(days, "Diária")).toHaveLength(4);
});
