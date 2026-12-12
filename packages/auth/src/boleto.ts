// Client-safe: reads a boleto's typed line (linha digitável) or scanned
// barcode and extracts amount and due date. Pure, no I/O.

export type Boleto = {
  codigo: string;
  valor: number | null; // centavos
  vencimento: string | null; // YYYY-MM-DD
};

/** Módulo 10 check digit used in each field of the typed line. */
export function mod10(digits: string) {
  let sum = 0;
  for (let i = digits.length - 1, w = 2; i >= 0; i--, w = w === 2 ? 1 : 2) {
    const p = Number(digits[i]) * w;
    sum += p > 9 ? p - 9 : p;
  }
  return (10 - (sum % 10)) % 10;
}

const DIA = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Fator de vencimento: days since 1997-10-07. It ran out at 9999 on
 * 2025-02-21 and restarted at 1000 on 2025-02-22, so pick the cycle closest
 * to the reference date.
 */
export function vencimentoDoFator(fator: number, hoje = Date.now()) {
  if (fator < 1000) return null;
  const antigo = Date.UTC(1997, 9, 7) + fator * DIA;
  const novo = Date.UTC(2025, 1, 22) + (fator - 1000) * DIA;
  return iso(Math.abs(novo - hoje) < Math.abs(antigo - hoje) ? novo : antigo);
}

/** Returns null when the code is not a valid boleto. */
export function lerBoleto(input: string, hoje = Date.now()): Boleto | null {
  const d = input.replace(/\D/g, "");
  // Bank boleto, typed line: 3 fields with mod-10 DVs, then DV, fator, valor.
  if (d.length === 47) {
    const campos: [string, number][] = [
      [d.slice(0, 9), 9],
      [d.slice(10, 20), 20],
      [d.slice(21, 31), 31],
    ];
    if (campos.some(([c, i]) => mod10(c) !== Number(d[i]))) return null;
    return {
      codigo: d,
      valor: Number(d.slice(37, 47)) || null,
      vencimento: vencimentoDoFator(Number(d.slice(33, 37)), hoje),
    };
  }
  // Scanned barcode (44 digits).
  if (d.length === 44) {
    if (d[0] === "8") return convenio(d);
    return {
      codigo: d,
      valor: Number(d.slice(9, 19)) || null,
      vencimento: vencimentoDoFator(Number(d.slice(5, 9)), hoje),
    };
  }
  // Utility/tax bill (convênio), typed line: 4 blocks of 11 digits + DV.
  if (d.length === 48 && d[0] === "8") {
    const blocos = [0, 1, 2, 3].map((i) => d.slice(i * 12, i * 12 + 11));
    // Value id 6/7 use módulo 10; 8/9 use módulo 11 (not checked here).
    if (["6", "7"].includes(d[2] ?? "")) {
      if (blocos.some((b, i) => mod10(b) !== Number(d[i * 12 + 11])))
        return null;
    }
    return convenio(blocos.join(""));
  }
  return null;
}

function convenio(barras: string): Boleto {
  // Third digit 6 or 8: the amount is in reais; 7 or 9: reference units.
  const reais = barras[2] === "6" || barras[2] === "8";
  return {
    codigo: barras,
    valor: reais ? Number(barras.slice(4, 15)) || null : null,
    vencimento: null,
  };
}
