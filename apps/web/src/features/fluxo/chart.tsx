import type { DiaProjetado } from "@gestor-financeiro/auth/fluxo";
import { short } from "./periods";

const compact = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  maximumFractionDigits: 1,
});
export function Chart({
  days,
  base,
  atual,
}: {
  days: DiaProjetado[];
  base?: DiaProjetado[];
  atual: number;
}) {
  const today = days.findIndex((d) => d.projetado);
  const values = [
    atual,
    ...days.map((d) => d.saldo),
    ...(base ?? []).map((d) => d.saldo),
  ];
  // Fit the real range; pull in zero only when the balance gets near it.
  let low = Math.min(...values);
  let high = Math.max(...values);
  const pad = (high - low || Math.abs(high) || 1) * 0.15;
  low = low - pad < 0 || low < pad * 3 ? Math.min(0, low - pad) : low - pad;
  high += pad;
  const x = (i: number) => (1000 * i) / (days.length - 1);
  const y = (v: number) =>
    high === low ? 110 : 12 + (196 * (high - v)) / (high - low);
  const point = `${x(today)},${y(atual)}`;
  const line = (rows: DiaProjetado[], start: number) =>
    rows.map((d, i) => `${x(start + i)},${y(d.saldo)}`).join(" ");
  const end = days[days.length - 1];
  return (
    <figure>
      <div className="cash-legend">
        <span>Realizado</span>
        <span>{base ? "Cenário" : "Projetado"}</span>
        {base && <span>Base</span>}
      </div>
      <div className="cash-plot">
        {[high, ...(low < 0 && y(low) - y(0) > 18 ? [0] : []), low].map((v) => (
          <span key={v} style={{ top: `${y(v) / 2.2}%` }}>
            {compact.format(v / 100)}
          </span>
        ))}
        <svg
          viewBox="0 0 1000 220"
          preserveAspectRatio="none"
          role="img"
          aria-label={`Saldo em reais. Hoje: ${atual / 100}. Projeção em ${short(end.data)}: ${end.saldo / 100}. Selecione Diária na tabela para consultar cada dia.`}
        >
          <title>Saldo realizado e projeção diária em reais</title>
          {low < 0 && y(0) < 220 && (
            <rect y={y(0)} width="1000" height={220 - y(0)} fill="#fff1ed" />
          )}
          <path
            d={`${low <= 0 ? `M0 ${y(0)}H1000 ` : ""}M${x(today)} 0v220`}
            stroke="#a39f94"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
          <g fill="none" strokeWidth="2.5" strokeLinejoin="round">
            <polyline
              points={`${line(days.slice(0, today), 0)} ${point}`}
              stroke="#343731"
            />
            {base && (
              <polyline
                points={`${point} ${line(base.slice(today), today)}`}
                stroke="#95988e"
              />
            )}
            <polyline
              points={`${point} ${line(days.slice(today), today)}`}
              stroke="#b94b0a"
              strokeDasharray="7 5"
            />
          </g>
        </svg>
        {[0, today, days.length - 1].map((i) => (
          <small key={i} style={{ left: `${x(i) / 10}%` }}>
            {i === today ? "Hoje" : short(days[i].data)}
          </small>
        ))}
      </div>
    </figure>
  );
}
