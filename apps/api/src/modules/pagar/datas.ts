import type { titulo } from "@gestor-financeiro/db/schema/pagar";

/** Today in Brazil, as YYYY-MM-DD. */
export function hojeBR(agora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(agora);
}

export function somarDias(data: string, n: number) {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Same day n months later, clamped to the month's last day (31/01 + 1 = 28/02). */
export function somarMeses(data: string, n: number) {
  const [y, m, d] = data.split("-").map(Number) as [number, number, number];
  const ultimo = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, ultimo)))
    .toISOString()
    .slice(0, 10);
}

export type Status =
  | "cancelada"
  | "paga"
  | "aprovacao"
  | "vencida"
  | "hoje"
  | "a_vencer";
export function statusDe(
  t: Pick<
    typeof titulo.$inferSelect,
    "canceladoEm" | "pagoEm" | "requerAprovacao" | "aprovadoEm" | "vencimento"
  >,
  hoje: string,
): Status {
  if (t.canceladoEm) return "cancelada";
  if (t.pagoEm) return "paga";
  if (t.requerAprovacao && !t.aprovadoEm) return "aprovacao";
  if (t.vencimento < hoje) return "vencida";
  return t.vencimento === hoje ? "hoje" : "a_vencer";
}
