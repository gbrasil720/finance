import { describe, expect, test } from "vitest";
import {
  aliquota,
  apurarMei,
  apurarSimples,
  configPadrao,
  receitasPorMes,
  vencimentoDas,
} from "./simples";

const R = (reais: number) => reais * 100;

describe("aliquota", () => {
  // RBT12 inside each band of each anexo: (RBT12 × Aliq − PD) / RBT12.
  test.each([
    [1, 100_000, 1, 0.04],
    [1, 300_000, 2, (300_000 * 0.073 - 5_940) / 300_000],
    [1, 500_000, 3, 0.06728],
    [1, 1_000_000, 4, (1_000_000 * 0.107 - 22_500) / 1_000_000],
    [1, 2_000_000, 5, (2_000_000 * 0.143 - 87_300) / 2_000_000],
    [1, 4_000_000, 6, (4_000_000 * 0.19 - 378_000) / 4_000_000],
    [2, 500_000, 3, (500_000 * 0.1 - 13_860) / 500_000],
    [2, 4_000_000, 6, (4_000_000 * 0.3 - 720_000) / 4_000_000],
    [3, 180_000, 1, 0.06],
    [3, 180_000.01, 2, (180_000.01 * 0.112 - 9_360) / 180_000.01],
    [3, 2_000_000, 5, (2_000_000 * 0.21 - 125_640) / 2_000_000],
    [4, 1_000_000, 4, (1_000_000 * 0.14 - 39_780) / 1_000_000],
    [4, 4_000_000, 6, (4_000_000 * 0.33 - 828_000) / 4_000_000],
    [5, 100_000, 1, 0.155],
    [5, 720_000, 3, (720_000 * 0.195 - 9_900) / 720_000],
    [5, 3_600_000, 5, (3_600_000 * 0.23 - 62_100) / 3_600_000],
  ] as const)("anexo %i, RBT12 %d: faixa %i", (anexo, rbt, faixa, efetiva) => {
    const a = aliquota(anexo, R(rbt));
    expect(a.faixa).toBe(faixa);
    expect(a.efetiva).toBeCloseTo(efetiva, 10);
  });

  test("band edges are inclusive", () => {
    expect(aliquota(1, R(180_000)).faixa).toBe(1);
    expect(aliquota(1, R(360_000)).faixa).toBe(2);
    expect(aliquota(1, R(4_800_000)).faixa).toBe(6);
    expect(aliquota(1, R(5_000_000)).faixa).toBe(6);
  });
});

const meses = (n: number, valor: number, ate = "2026-10") => {
  const [a, m] = ate.split("-").map(Number) as [number, number];
  return Array.from({ length: n }, (_, i) => ({
    mes: new Date(Date.UTC(a, m - 1 - i, 1)).toISOString().slice(0, 7),
    mercadoria: valor,
    servico: 0,
  }));
};

describe("apurarSimples", () => {
  test("RBT12 from the 12 months before, plus the manual adjustment", () => {
    const receitas = [
      ...meses(13, R(40_000)), // the 13th month falls out of the window
      { mes: "2026-11", mercadoria: R(50_000), servico: 0 },
    ];
    const das = apurarSimples(
      { ...configPadrao, rbt12Ajuste: R(20_000) },
      receitas,
      "2026-11",
    );
    expect(das.rbt12Notas).toBe(R(480_000));
    expect(das.rbt12).toBe(R(500_000));
    expect(das.parcelas).toEqual([
      expect.objectContaining({ anexo: 1, faixa: 3, receita: R(50_000) }),
    ]);
    // 50.000 × 6,728% = 3.364,00
    expect(das.valor).toBe(R(3_364));
  });

  test("first month: RBT12 is the month's revenue × 12", () => {
    const das = apurarSimples(
      configPadrao,
      [{ mes: "2026-11", mercadoria: R(10_000), servico: 0 }],
      "2026-11",
    );
    expect(das.rbt12).toBe(R(120_000));
    expect(das.valor).toBe(R(400));
    expect(das.avisos[0]).toMatch(/início de atividade/);
  });

  test("services go to their own anexo, at the same RBT12", () => {
    const das = apurarSimples(
      { ...configPadrao, anexoServico: 3 },
      [
        ...meses(12, R(15_000)),
        { mes: "2026-11", mercadoria: R(10_000), servico: R(5_000) },
      ],
      "2026-11",
    );
    expect(das.rbt12).toBe(R(180_000));
    expect(das.parcelas.map((p) => [p.anexo, p.valor])).toEqual([
      [1, R(400)],
      [3, R(300)],
    ]);
    expect(das.valor).toBe(R(700));
  });

  test("Fator R: anexo V goes to III at 28% of payroll", () => {
    const base = [
      ...meses(12, R(15_000)),
      { mes: "2026-11", mercadoria: R(10_000), servico: 0 },
    ];
    const cfg = { ...configPadrao, anexo: 5 as const, fatorR: true };
    const com = apurarSimples({ ...cfg, folha12: R(50_400) }, base, "2026-11");
    expect(com.fatorR).toBeCloseTo(0.28);
    expect(com.parcelas[0]).toMatchObject({ anexo: 3, valor: R(600) });
    const sem = apurarSimples({ ...cfg, folha12: R(50_399) }, base, "2026-11");
    expect(sem.parcelas[0]).toMatchObject({ anexo: 5, valor: R(1_550) });
    // No payroll informed: conservative anexo V, with a warning.
    const nada = apurarSimples({ ...cfg, anexo: 3 }, base, "2026-11");
    expect(nada.parcelas[0]?.anexo).toBe(5);
    expect(nada.avisos.join()).toMatch(/folha/);
    // Without the flag, the anexo stays as configured.
    expect(
      apurarSimples({ ...configPadrao, anexo: 3 }, base, "2026-11").parcelas[0]
        ?.anexo,
    ).toBe(3);
  });

  test("warns over the sublimit and the Simples limit", () => {
    const sub = apurarSimples(
      configPadrao,
      [...meses(12, R(310_000)), { mes: "2026-11", mercadoria: 1, servico: 0 }],
      "2026-11",
    );
    expect(sub.avisos.join()).toMatch(/sublimite/);
    const fora = apurarSimples(
      configPadrao,
      [...meses(12, R(410_000)), { mes: "2026-11", mercadoria: 1, servico: 0 }],
      "2026-11",
    );
    expect(fora.avisos.join()).toMatch(/sair do Simples/);
  });
});

test("receitasPorMes: sales by kind, net of sales returns", () => {
  expect(
    receitasPorMes([
      { mes: "2026-11", lado: "saida", cfop: "5102", valor: 1000 },
      { mes: "2026-11", lado: "saida", cfop: "5933", valor: 300 },
      { mes: "2026-11", lado: "saida", cfop: "5551", valor: 999 }, // asset sale
      { mes: "2026-11", lado: "entrada", cfop: "1202", valor: 200 },
      { mes: "2026-11", lado: "entrada", cfop: "1102", valor: 999 }, // purchase
    ]),
  ).toEqual([{ mes: "2026-11", mercadoria: 800, servico: 300 }]);
});

describe("apurarMei", () => {
  test("fixed value by activity", () => {
    // 2026: salário mínimo R$ 1.621,00 → INSS R$ 81,05
    expect(apurarMei("comercio", [], "2026-11").valor).toBe(8_205);
    expect(apurarMei("servico", [], "2026-11").valor).toBe(8_605);
    expect(apurarMei("ambos", [], "2026-11").valor).toBe(8_705);
    expect(apurarMei("comercio", [], "2025-03").valor).toBe(7_690);
  });

  test("warns past the yearly limit", () => {
    const ano = (v: number) => [
      { mes: "2025-12", mercadoria: R(90_000), servico: 0 }, // other year
      { mes: "2026-01", mercadoria: R(v), servico: 0 },
    ];
    expect(apurarMei("comercio", ano(80_000), "2026-11").avisos).toEqual([]);
    const ex = apurarMei("comercio", ano(90_000), "2026-11");
    expect(ex.receitaAno).toBe(R(90_000));
    expect(ex.avisos[0]).toMatch(/limite/);
    expect(apurarMei("comercio", ano(98_000), "2026-11").avisos[0]).toMatch(
      /retroage/,
    );
  });
});

test("vencimentoDas: day 20 of the next month", () => {
  expect(vencimentoDas("2026-11")).toBe("2026-12-20");
  expect(vencimentoDas("2026-12")).toBe("2027-01-20");
});
