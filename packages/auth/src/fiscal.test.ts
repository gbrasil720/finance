import { expect, test } from "vitest";
import { apurar, vencimentoPadrao } from "./fiscal";

const mes = (m: string, s: number[], e: number[]) => ({
  mes: m,
  saida: { produtos: s[0] ?? 0, icms: s[1] ?? 0, ipi: s[2] ?? 0 },
  entrada: { produtos: e[0] ?? 0, icms: e[1] ?? 0, ipi: e[2] ?? 0 },
});

test("ICMS credit carries to the next month", () => {
  const meses = [
    mes("2026-10", [1000, 180], [5000, 900]),
    mes("2026-11", [10000, 1800], [0, 0]),
  ];
  const out = apurar("presumido", meses, "2026-11");
  expect(out?.find((l) => l.tributo === "icms")).toEqual({
    tributo: "icms",
    debito: 1800,
    credito: 0,
    saldoAnterior: 720,
    aRecolher: 1080,
    saldoCredor: 0,
  });
  // Presumido: cumulative PIS 0.65% on sales, no credits.
  expect(out?.find((l) => l.tributo === "pis")).toMatchObject({
    debito: 65,
    credito: 0,
    aRecolher: 65,
  });
});

test("Real takes PIS/COFINS credits on purchases", () => {
  const out = apurar("real", [mes("2026-11", [100000], [40000])], "2026-11");
  expect(out?.find((l) => l.tributo === "cofins")).toMatchObject({
    debito: 7600,
    credito: 3040,
    aRecolher: 4560,
  });
});

test("Simples and empty months", () => {
  expect(apurar("simples", [], "2026-11")).toBeNull();
  expect(apurar("real", [], "2026-11")?.every((l) => l.aRecolher === 0)).toBe(
    true,
  );
});

test("due dates", () => {
  expect(vencimentoPadrao("2026-12", "pis")).toBe("2027-01-25");
  expect(vencimentoPadrao("2026-11", "icms")).toBe("2026-12-20");
});
