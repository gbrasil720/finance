import type { DiaProjetado } from "@gestor-financeiro/auth/fluxo";

export type Interval = "Diária" | "Semanal" | "Mensal";
export function shift(day: string, n: number) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}
function start(day: string, interval: Interval) {
  if (interval === "Mensal") return day.slice(0, 7);
  if (interval === "Semanal")
    return shift(day, -((new Date(day).getUTCDay() + 6) % 7));
  return day;
}
export function group(days: DiaProjetado[], interval: Interval) {
  const rows = new Map<string, DiaProjetado & { fim: string }>();
  for (const day of days) {
    const key = start(day.data, interval);
    const row = rows.get(key);
    if (!row) {
      rows.set(key, { ...day, fim: day.data });
      continue;
    }
    row.fim = day.data;
    row.saldo = day.saldo;
    row.projetado = day.projetado;
    row.entradasRealizadas += day.entradasRealizadas;
    row.saidasRealizadas += day.saidasRealizadas;
    row.entradasPrevistas += day.entradasPrevistas;
    row.saidasPrevistas += day.saidasPrevistas;
  }
  return [...rows.values()];
}
export function short(day: string) {
  return day.slice(5).split("-").reverse().join("/");
}
