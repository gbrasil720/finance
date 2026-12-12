import { expect, test } from "vitest";
import { lerBoleto, mod10, vencimentoDoFator } from "./boleto";

const hoje = Date.UTC(2026, 11, 12);

test("mod10 matches a known Banco do Brasil field", () => {
  expect(mod10("001900000")).toBe(9); // "00190.00009"
});

test("fator de vencimento handles the 2025 restart", () => {
  expect(vencimentoDoFator(9999, Date.UTC(2025, 0, 1))).toBe("2025-02-21");
  expect(vencimentoDoFator(1000, hoje)).toBe("2025-02-22");
  expect(vencimentoDoFator(1658, hoje)).toBe("2026-12-12");
  expect(vencimentoDoFator(0, hoje)).toBeNull();
});

/** Builds a valid typed line from barcode parts, so the test needs no fixture. */
function linha(fator: string, valor: string) {
  const c1 = "001900000";
  const c2 = "0123456789";
  const c3 = "0000000123";
  return `${c1}${mod10(c1)}${c2}${mod10(c2)}${c3}${mod10(c3)}1${fator}${valor}`;
}

test("reads amount and due date from a bank typed line", () => {
  const l = linha("1658", "0000123456");
  const masked = `${l.slice(0, 5)}.${l.slice(5, 10)} ${l.slice(10, 15)}.${l.slice(15, 21)} ${l.slice(21, 26)}.${l.slice(26, 32)} ${l[32]} ${l.slice(33)}`;
  expect(lerBoleto(masked, hoje)).toEqual({
    codigo: l,
    valor: 123456,
    vencimento: "2026-12-12",
  });
  // A typo in a field breaks its check digit.
  expect(lerBoleto(`${l.slice(0, 3)}5${l.slice(4)}`, hoje)).toBeNull();
});

test("reads a scanned bank barcode and a utility bill", () => {
  const barras = `0019${"1"}1658${"0000005000"}${"0".repeat(25)}`;
  expect(lerBoleto(barras, hoje)).toMatchObject({
    valor: 5000,
    vencimento: "2026-12-12",
  });
  const conta = `8360${"00000015990"}${"0".repeat(29)}`;
  expect(lerBoleto(conta, hoje)).toMatchObject({
    valor: 15990,
    vencimento: null,
  });
  expect(lerBoleto("123", hoje)).toBeNull();
});
