import type { DadosEmpresa } from "./rascunho";

/**
 * Which monthly revenue band (index into `faixas`) Contas pre-selects from
 * the company's size and CNAE. A design hypothesis, not market data
 * (RATIONALE, "Empresa · primeiro passo"): swap it for a validated mapping.
 * Without size or CNAE, the person picks.
 */
export function faixaSugerida({
  porte,
  cnae,
  regime,
}: Pick<DadosEmpresa, "porte" | "cnae" | "regime">): number | null {
  if (!porte || !cnae) return null;
  if (porte === "micro" || regime === "mei") return 0;
  // Retail (CNAE division 47).
  if (cnae.startsWith("47")) return 1;
  return 2;
}
