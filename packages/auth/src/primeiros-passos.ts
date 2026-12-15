// Client-safe: the onboarding simulator (web) and what it saves (API).
// Values are design assumptions to try the product, not sector averages:
// every band keeps the same proportions (see the onboarding RATIONALE).

/** Monthly revenue bands and the base each one simulates, in centavos. */
export const faixas = [
  { nome: "Até R$ 30 mil", base: 2_000_000 },
  { nome: "R$ 30 a 100 mil", base: 6_000_000 },
  { nome: "R$ 100 a 300 mil", base: 18_000_000 },
  { nome: "Acima de R$ 300 mil", base: 40_000_000 },
] as const;

/** Recurring bills: share of the band's base, due on a day of the month. */
export const categorias = [
  { nome: "Aluguel", pct: 8, dia: 10, entrada: false },
  { nome: "Folha", pct: 25, dia: 5, entrada: false },
  { nome: "Fornecedor", pct: 20, dia: 22, entrada: false },
  { nome: "Impostos", pct: 10, dia: 20, entrada: false },
  // Conservative: only 40% of the base arrives, as one receipt.
  { nome: "Cliente recorrente", pct: 40, dia: 10, entrada: true },
  { nome: "Energia", pct: 2, dia: 12, entrada: false },
] as const;
export type Categoria = (typeof categorias)[number]["nome"];
export const nomesCategoria = categorias.map((c) => c.nome) as [
  Categoria,
  ...Categoria[],
];
/** Switched on when a band is first picked; taxes and energy start off. */
export const iniciais: Categoria[] = [
  "Aluguel",
  "Folha",
  "Fornecedor",
  "Cliente recorrente",
];
/** How many monthly títulos each chosen bill becomes once saved. */
export const MESES_PREVISTOS = 12;

export type ContaPrevista = { nome: Categoria; valor: number; dia: number };

export const categoria = (nome: Categoria) =>
  categorias.find((c) => c.nome === nome) ?? categorias[0];

/** Typical amount of a bill for a band, in centavos. */
export function sugerido(faixa: number, nome: Categoria) {
  return Math.round(((faixas[faixa]?.base ?? 0) * categoria(nome).pct) / 100);
}

function data(iso: string) {
  return new Date(`${iso}T00:00:00Z`);
}
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function somarDias(hoje: string, n: number) {
  const d = data(hoje);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

/** `dia` of the month, or the month's last day when it is shorter. */
function caiNoDia(d: Date, dia: number) {
  const ultimo = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return d.getUTCDate() === Math.min(dia, ultimo);
}

/** The next `vezes` due dates of a monthly bill, starting tomorrow. */
export function vencimentos(hoje: string, dia: number, vezes: number) {
  const datas: string[] = [];
  const d = data(hoje);
  while (datas.length < vezes) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (caiNoDia(d, dia)) datas.push(iso(d));
  }
  return datas;
}

/**
 * Daily closing balance from tomorrow for `dias` days: index 0 is today.
 * `primeiroNegativo` is the index of the first day below zero, or null.
 */
export function projetar(
  saldo: number,
  contas: ContaPrevista[],
  hoje: string,
  dias: number,
) {
  const saldos = [saldo];
  const eventos: {
    dia: number;
    data: string;
    nome: Categoria;
    valor: number;
    saldo: number;
  }[] = [];
  let v = saldo;
  let primeiroNegativo: number | null = v < 0 ? 0 : null;
  const d = data(hoje);
  for (let i = 1; i <= dias; i++) {
    d.setUTCDate(d.getUTCDate() + 1);
    for (const c of contas) {
      if (!c.valor || !caiNoDia(d, c.dia)) continue;
      const valor = categoria(c.nome).entrada ? c.valor : -c.valor;
      v += valor;
      eventos.push({ dia: i, data: iso(d), nome: c.nome, valor, saldo: v });
    }
    if (v < 0 && primeiroNegativo === null) primeiroNegativo = i;
    saldos.push(v);
  }
  return { saldos, eventos, primeiroNegativo, final: v };
}
