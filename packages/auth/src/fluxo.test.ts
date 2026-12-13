import { describe, expect, it } from "vitest";
import { type DiaFluxo, projetar } from "./fluxo";

const dia = (data: string, d: Partial<DiaFluxo> = {}): DiaFluxo => ({
  data,
  entradasRealizadas: 0,
  saidasRealizadas: 0,
  entradasPrevistas: 0,
  saidasPrevistas: 0,
  ...d,
});
const dias = [
  dia("2026-01-01", { entradasRealizadas: 100, entradasPrevistas: 999 }),
  dia("2026-01-02", { saidasRealizadas: 30, saidasPrevistas: 50 }),
  dia("2026-01-03", { entradasPrevistas: 200 }),
  dia("2026-01-04", { saidasPrevistas: 400 }),
];

describe("projetar", () => {
  it("uses realised past, realised + forecast today, forecast ahead", () => {
    const r = projetar(0, "2026-01-02", dias);
    expect(r.dias.map((d) => d.saldo)).toEqual([100, 20, 220, -180]);
    expect(r.dias.map((d) => d.projetado)).toEqual([false, true, true, true]);
    expect(r.primeiroNegativo?.data).toBe("2026-01-04");
    expect(r.menor?.saldo).toBe(-180);
  });
  it("past forecasts never move the balance", () => {
    expect(projetar(0, "2026-01-05", dias).dias.at(-1)?.saldo).toBe(70);
  });
  it("applies receipt share, delay and one-off amounts from today on", () => {
    const r = projetar(0, "2026-01-02", dias, {
      recebimentoPct: 50,
      atrasoRecebimentoDias: 1,
      extras: [
        { data: "2026-01-02", valor: -10 },
        { data: "2026-01-01", valor: -1000 },
      ],
    });
    // 200 forecast on day 3 arrives as 100 on day 4; past extra ignored.
    expect(r.dias.map((d) => d.saldo)).toEqual([100, 10, 10, -290]);
  });
});
