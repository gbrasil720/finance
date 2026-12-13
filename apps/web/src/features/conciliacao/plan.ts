import type { Line } from "./shared";
export function plan(lines: Line[]) {
  const winners = new Map<string, { linhaId: string; score: number }>();
  let count = 0;
  for (const line of lines) {
    const top = line.sugestoes[0];
    if (!top) continue;
    count++;
    const current = winners.get(top.id);
    if (!current || current.score < top.score)
      winners.set(top.id, { linhaId: line.id, score: top.score });
  }
  return {
    pairs: Array.from(winners, ([movimentoId, { linhaId }]) => ({
      movimentoId,
      linhaId,
    })),
    conflicts: count - winners.size,
  };
}
