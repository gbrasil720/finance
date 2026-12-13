/** Cash-flow projection, shared by the API and the what-if simulator. */
export type DiaFluxo = {
  data: string;
  entradasRealizadas: number;
  saidasRealizadas: number;
  entradasPrevistas: number;
  saidasPrevistas: number;
};
export type Cenario = {
  /** Share of expected receipts that actually arrive, 0–100. */
  recebimentoPct?: number;
  /** Expected receipts arrive this many days late. */
  atrasoRecebimentoDias?: number;
  /** One-off amounts (negative = expense) on a given day. */
  extras?: { data: string; valor: number }[];
};
export type DiaProjetado = DiaFluxo & { saldo: number; projetado: boolean };

/**
 * Running balance: realised movements up to yesterday, then today's realised
 * movements plus every open forecast from today on. `dias` must be one entry
 * per consecutive day. The scenario only touches today and later; receipts
 * pushed past the last day drop out of the window.
 */
export function projetar(
  saldoInicial: number,
  hoje: string,
  dias: DiaFluxo[],
  cenario: Cenario = {},
) {
  const pct = (cenario.recebimentoPct ?? 100) / 100;
  const atraso = cenario.atrasoRecebimentoDias ?? 0;
  const futuro = dias.map((d) => ({
    ...d,
    entradasPrevistas: d.data < hoje ? d.entradasPrevistas : 0,
  }));
  dias.forEach((d, i) => {
    if (d.data < hoje) return;
    const alvo = futuro[i + atraso];
    if (alvo) alvo.entradasPrevistas += Math.round(d.entradasPrevistas * pct);
  });
  for (const e of cenario.extras ?? []) {
    const alvo = futuro.find((d) => d.data === e.data && d.data >= hoje);
    if (!alvo) continue;
    if (e.valor > 0) alvo.entradasPrevistas += e.valor;
    else alvo.saidasPrevistas -= e.valor;
  }
  let saldo = saldoInicial;
  let menor: DiaProjetado | undefined;
  let primeiroNegativo: DiaProjetado | undefined;
  const linhas = futuro.map((d): DiaProjetado => {
    const projetado = d.data >= hoje;
    if (d.data <= hoje) saldo += d.entradasRealizadas - d.saidasRealizadas;
    if (projetado) saldo += d.entradasPrevistas - d.saidasPrevistas;
    const linha = { ...d, saldo, projetado };
    if (projetado && (!menor || saldo < menor.saldo)) menor = linha;
    if (projetado && saldo < 0 && !primeiroNegativo) primeiroNegativo = linha;
    return linha;
  });
  return { dias: linhas, menor, primeiroNegativo };
}
