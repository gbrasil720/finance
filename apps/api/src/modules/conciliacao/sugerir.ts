/** How far apart (days) a bank line and a movement may be to match. */
export const JANELA = 7;

export type Candidato = {
  id: string;
  data: string;
  valor: number;
  descricao: string;
};

const palavras = (s: string) =>
  new Set(
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3),
  );

const dias = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Suggests movements for a bank line: same amount, at most JANELA days
 * apart; closer dates and shared words rank higher. Best first, top 3.
 */
export function sugerir(
  linha: { data: string; valor: number; descricao: string },
  movimentos: Candidato[],
) {
  const termos = palavras(linha.descricao);
  return movimentos
    .filter(
      (m) => m.valor === linha.valor && dias(m.data, linha.data) <= JANELA,
    )
    .map((m) => {
      let comuns = 0;
      for (const w of palavras(m.descricao)) if (termos.has(w)) comuns++;
      const score =
        100 - dias(m.data, linha.data) * 5 + Math.min(comuns, 4) * 5;
      return { ...m, score: Math.round(score) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}
