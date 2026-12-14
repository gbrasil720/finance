import { describe, expect, test } from "vitest";
import {
  darfIrrf,
  divergenciasNatureza,
  levaNatureza,
  naturezaDe,
  naturezasRendimento,
} from "./natureza-rendimento";

describe("natureza do rendimento", () => {
  test("codes are unique, 5 digits, PF or PJ by series", () => {
    const codigos = naturezasRendimento.map((n) => n.codigo);
    expect(new Set(codigos).size).toBe(codigos.length);
    for (const n of naturezasRendimento) {
      expect(n.codigo).toMatch(/^\d{5}$/);
      expect(n.beneficiario).toBe(n.codigo.startsWith("15") ? "pj" : "pf");
    }
  });

  test("Anexo I: código de receita and IRRF rate", () => {
    expect(naturezaDe("15099")).toMatchObject({
      darf: "1708",
      aliquota: 150,
      csrf: true,
    });
    expect(naturezaDe("15043")).toMatchObject({ darf: "1708", aliquota: 100 });
    expect(naturezaDe("15001")?.darf).toBe("3280");
    expect(naturezaDe("15001")?.csrf).toBeUndefined();
    expect(naturezaDe("15047")?.darf).toBe("5944");
    expect(naturezaDe("10002")?.darf).toBe("0588");
    expect(naturezaDe("13002")?.darf).toBe("3208");
    expect(naturezaDe("20001")).toBeUndefined();
  });

  test("divergences warn, matching withholdings stay quiet", () => {
    expect(
      divergenciasNatureza("15014", { pf: false, irrf: 150, csrf: true }),
    ).toEqual([]);
    expect(
      divergenciasNatureza("10002", { pf: true, irrf: null, csrf: false }),
    ).toEqual([]);
    expect(
      divergenciasNatureza("15043", { pf: false, irrf: 150, csrf: true }),
    ).toEqual([
      "15043 (DARF 1708) retém IRRF de 1,00%, mas a alíquota aplicada foi 1,50%",
    ]);
    expect(
      divergenciasNatureza("15001", { pf: false, irrf: 150, csrf: true }),
    ).toEqual(["15001 não tem retenção de CSRF (PIS/Cofins/CSLL)"]);
    expect(
      divergenciasNatureza("13002", { pf: false, irrf: 150, csrf: false }),
    ).toEqual([
      "13002 é para pessoa física, mas o favorecido é pessoa jurídica",
    ]);
    expect(
      divergenciasNatureza("99999", { pf: false, irrf: 150, csrf: false }),
    ).toEqual(["Natureza 99999 fora da tabela"]);
  });

  test("IRRF DARF: the natureza's code, else 0588 (PF) or 1708 (PJ)", () => {
    expect(darfIrrf("13002", true)).toBe("3208");
    expect(darfIrrf("15047", false)).toBe("5944");
    expect(darfIrrf("15001", false)).toBe("3280");
    expect(darfIrrf(null, true)).toBe("0588");
    expect(darfIrrf(null, false)).toBe("1708");
  });

  test("natureza goes with IRRF, or CSRF from a PJ only", () => {
    expect(levaNatureza({ pf: false, irrf: false, csrf: true })).toBe(true);
    expect(levaNatureza({ pf: true, irrf: false, csrf: true })).toBe(false);
    expect(levaNatureza({ pf: true, irrf: true, csrf: false })).toBe(true);
    expect(levaNatureza({ pf: false, irrf: false, csrf: false })).toBe(false);
  });
});
