import { describe, expect, test } from "vitest";
import {
  calcularRetencoes,
  documentoGuia,
  irrfPf,
  tributoDaGuia,
  valorRetido,
  vencimentoRetencao,
} from "./retencoes";

describe("retenções", () => {
  test("rounds half up to the centavo", () => {
    expect(valorRetido(100_00, 150)).toBe(150);
    expect(valorRetido(33_33, 150)).toBe(50); // 49,995 -> 50
    expect(valorRetido(33_32, 150)).toBe(50); // 49,98 -> 50
    expect(valorRetido(33_30, 150)).toBe(50); // 49,95
    expect(valorRetido(1_01, 465)).toBe(5); // 4,6965
    expect(valorRetido(1_000_000_000_000, 1100)).toBe(110_000_000_000);
  });

  test("gross, withholdings and net of a professional service", () => {
    const r = calcularRetencoes(10_000_00, [
      { tributo: "irrf", aliquota: 150 },
      { tributo: "csrf", aliquota: 465 },
      { tributo: "iss", aliquota: 500 },
    ]);
    expect(r.retencoes.map((x) => x.valor)).toEqual([150_00, 465_00, 500_00]);
    expect(r.total).toBe(1_115_00);
    expect(r.liquido).toBe(8_885_00);
  });

  test("CSRF of R$ 10 or less is waived, above it is withheld", () => {
    // 215,05 × 4,65% = 9,9998 -> R$ 10,00: waived
    const ate = calcularRetencoes(215_05, [{ tributo: "csrf", aliquota: 465 }]);
    expect(ate.retencoes[0]).toMatchObject({ valor: 0, dispensada: true });
    expect(ate.liquido).toBe(215_05);
    // 215,06 × 4,65% = 10,0003 -> R$ 10,00 still waived
    expect(
      calcularRetencoes(215_06, [{ tributo: "csrf", aliquota: 465 }])
        .retencoes[0]?.dispensada,
    ).toBe(true);
    // 215,16 × 4,65% = 10,0049 -> 10,00; 215,17 -> 10,0054 -> 10,01
    const acima = calcularRetencoes(215_17, [
      { tributo: "csrf", aliquota: 465 },
    ]);
    expect(acima.retencoes[0]).toMatchObject({
      valor: 10_01,
      dispensada: false,
    });
    // The waiver is CSRF only: a tiny IRRF is still withheld.
    expect(
      calcularRetencoes(100_00, [{ tributo: "irrf", aliquota: 150 }])
        .retencoes[0]?.valor,
    ).toBe(1_50);
  });

  test("INSS on a reduced base (materials left out)", () => {
    const r = calcularRetencoes(10_000_00, [
      { tributo: "inss", aliquota: 1100, base: 7_000_00 },
    ]);
    expect(r.retencoes[0]).toMatchObject({ base: 7_000_00, valor: 770_00 });
    expect(r.liquido).toBe(9_230_00);
  });

  test("IRRF of a pessoa física: progressive table less the 2026 reduction", () => {
    // Exempt band, and up to R$ 5.000 the reduction zeroes the tax.
    expect(irrfPf(2_000_00)).toBe(0);
    expect(irrfPf(4_000_00)).toBe(0);
    expect(irrfPf(5_000_00)).toBe(0);
    // 6.000: 27,5% − 908,73 = 741,27; reduction 978,62 − 798,87 = 179,75.
    expect(irrfPf(6_000_00)).toBe(561_52);
    // From R$ 7.350 on, no reduction: 10.000 × 27,5% − 908,73.
    expect(irrfPf(7_350_00)).toBe(1_112_52);
    expect(irrfPf(10_000_00)).toBe(1_841_27);
    // The rate is ignored for a PF's IRRF; CSRF keeps its rate.
    const pf = calcularRetencoes(
      6_000_00,
      [
        { tributo: "irrf", aliquota: 150 },
        { tributo: "inss", aliquota: 1100 },
      ],
      { pf: true },
    );
    expect(pf.retencoes.map((r) => r.valor)).toEqual([561_52, 660_00]);
    expect(
      calcularRetencoes(6_000_00, [{ tributo: "irrf", aliquota: 150 }])
        .retencoes[0]?.valor,
    ).toBe(90_00);
  });

  test("rejects bad input", () => {
    expect(() =>
      calcularRetencoes(100_00, [
        { tributo: "inss", aliquota: 1100, base: 100_01 },
      ]),
    ).toThrow("maior que o valor bruto");
    expect(() =>
      calcularRetencoes(100_00, [
        { tributo: "irrf", aliquota: 150 },
        { tributo: "irrf", aliquota: 100 },
      ]),
    ).toThrow("duas vezes");
    expect(() =>
      calcularRetencoes(1, [{ tributo: "irrf", aliquota: 10000 }]),
    ).toThrow("todo o valor");
  });

  test("due dates: day 20 (10 for ISS) of the next month, before weekends", () => {
    expect(vencimentoRetencao("irrf", "2026-01-15")).toBe("2026-02-20");
    expect(vencimentoRetencao("csrf", "2026-12-31")).toBe("2027-01-20");
    // 20/06/2026 is a Saturday, 20/09/2026 a Sunday: both move to Friday.
    expect(vencimentoRetencao("inss", "2026-05-02")).toBe("2026-06-19");
    expect(vencimentoRetencao("irrf", "2026-08-10")).toBe("2026-09-18");
    expect(vencimentoRetencao("iss", "2026-03-31")).toBe("2026-04-10");
  });

  test("INSS under R$ 10 is waived, R$ 10 is withheld", () => {
    // 90,90 × 11% = 9,999 -> R$ 10,00: withheld (only below R$ 10 is waived)
    expect(
      calcularRetencoes(90_90, [{ tributo: "inss", aliquota: 1100 }])
        .retencoes[0],
    ).toMatchObject({ valor: 10_00, dispensada: false });
    // 90,86 × 11% = 9,9946 -> 9,99: waived
    const r = calcularRetencoes(90_86, [{ tributo: "inss", aliquota: 1100 }]);
    expect(r.retencoes[0]).toMatchObject({ valor: 0, dispensada: true });
    expect(r.liquido).toBe(90_86);
  });

  test("IRRF under R$ 10 is withheld but waits for the next DARF", () => {
    const pouco = calcularRetencoes(600_00, [
      { tributo: "irrf", aliquota: 150 },
    ]);
    expect(pouco.retencoes[0]).toMatchObject({
      valor: 9_00,
      dispensada: false,
      acumular: true,
    });
    expect(pouco.liquido).toBe(591_00);
    expect(
      calcularRetencoes(666_67, [{ tributo: "irrf", aliquota: 150 }])
        .retencoes[0],
    ).toMatchObject({ valor: 10_00, acumular: false });
  });

  test("IRRF guide carries its código de receita and reads back", () => {
    expect(documentoGuia("irrf", "0588")).toBe("DARF 0588");
    expect(documentoGuia("csrf", "0588")).toBe("DARF 5952");
    expect(tributoDaGuia("DARF 3208")).toBe("irrf");
    expect(tributoDaGuia("DARF 1708")).toBe("irrf");
    expect(tributoDaGuia("DARF 5952")).toBe("csrf");
    expect(tributoDaGuia("DARF 9999")).toBeNull();
    expect(tributoDaGuia(null)).toBeNull();
  });
});
