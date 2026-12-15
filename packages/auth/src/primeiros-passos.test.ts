import { describe, expect, test } from "vitest";
import {
  categoria,
  iniciais,
  projetar,
  sugerido,
  vencimentos,
} from "./primeiros-passos";

describe("primeiros passos", () => {
  test("typical values follow the band's base", () => {
    expect(sugerido(1, "Aluguel")).toBe(480_000);
    expect(sugerido(1, "Folha")).toBe(1_500_000);
    expect(sugerido(3, "Cliente recorrente")).toBe(16_000_000);
    expect(sugerido(0, "Energia")).toBe(40_000);
  });

  test("the four-tap path goes negative on payroll day", () => {
    const contas = iniciais.map((nome) => ({
      nome,
      valor: sugerido(1, nome),
      dia: categoria(nome).dia,
    }));
    const p = projetar(2_000_000, contas, "2026-12-15", 30);
    expect(p.saldos[7]).toBe(800_000); // 22/12, supplier
    expect(p.primeiroNegativo).toBe(21); // 05/01
    expect(p.saldos[21]).toBe(-700_000);
    expect(p.final).toBe(1_220_000);
  });

  test("the ready-made example ends at R$ 10.400", () => {
    const p = projetar(
      1_865_000,
      [
        { nome: "Aluguel", valor: 420_000, dia: 18 },
        { nome: "Fornecedor", valor: 865_000, dia: 22 },
        { nome: "Folha", valor: 780_000, dia: 5 },
        { nome: "Cliente recorrente", valor: 1_240_000, dia: 10 },
      ],
      "2026-12-15",
      30,
    );
    expect(p.final).toBe(1_040_000);
    expect(p.eventos.map((e) => e.data)).toEqual([
      "2026-12-18",
      "2026-12-22",
      "2027-01-05",
      "2027-01-10",
    ]);
  });

  test("a negative opening balance is negative today", () => {
    expect(projetar(-1, [], "2026-12-15", 30).primeiroNegativo).toBe(0);
    expect(projetar(0, [], "2026-12-15", 30).primeiroNegativo).toBeNull();
  });

  test("due dates start tomorrow and fall on the last day of short months", () => {
    expect(vencimentos("2026-12-15", 15, 2)).toEqual([
      "2027-01-15",
      "2027-02-15",
    ]);
    expect(vencimentos("2027-01-15", 31, 3)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
    ]);
  });
});
