import { dre, type LinhaDre, margens, pct } from "@gestor-financeiro/auth/dre";
import { months } from "../orcamento/model";

type Named = { id: string; nome: string };
type Entry = {
  contaId: string | null;
  centroCustoId: string | null;
  mes: string;
  valor: number;
};
const layout: [LinhaDre, string, string?][] = [
  ["receitaBruta", "Receita bruta", "1"],
  ["deducoes", "Deduções", "2"],
  ["receitaLiquida", "Receita líquida"],
  ["custos", "Custos", "3"],
  ["lucroBruto", "Lucro bruto"],
  ["despesas", "Despesas operacionais", "4"],
  ["ebitda", "EBITDA"],
  ["financeiro", "Resultado financeiro", "5"],
  ["lair", "LAIR"],
  ["impostos", "IR e CSLL", "6"],
  ["lucroLiquido", "Lucro líquido"],
];
export function period(year: number, month: number, ytd: boolean) {
  const previousYear = ytd || month === 1 ? year - 1 : year;
  const previousMonth = ytd ? month : month === 1 ? 12 : month - 1;
  const key = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
  const label = (y: number, m: number) =>
    `${ytd && m > 1 ? "Jan–" : ""}${months[m - 1]}/${y}`;
  return {
    de: key(previousYear, ytd ? 1 : previousMonth),
    previousEnd: key(previousYear, previousMonth),
    start: key(year, ytd ? 1 : month),
    ate: key(year, month),
    headers: [
      "DRE gerencial",
      label(year, month),
      "AV %",
      label(previousYear, previousMonth),
      "Variação %",
    ],
  };
}
function line(name: string, current: number, previous: number, base: number) {
  return {
    name,
    current,
    previous,
    av: pct(current, base),
    // Same sign: growth of the amount (costs up = +). Sign flip: move over |previous|.
    change:
      current * previous >= 0
        ? pct(Math.abs(current) - Math.abs(previous), Math.abs(previous))
        : pct(current - previous, Math.abs(previous)),
  };
}
function ranking(values: Map<string, number>, names: Map<string, string>) {
  // Net of refunds and credits; accounts that net to a credit drop out.
  const net = Array.from(values).filter(([, v]) => v > 0);
  const total = net.reduce((a, [, v]) => a + v, 0);
  return net
    .map(([id, value]) => ({
      id,
      name: names.get(id) ?? "Sem centro",
      value,
      share: pct(value, total),
    }))
    .sort((a, b) => b.value - a.value);
}
export function report(
  range: ReturnType<typeof period>,
  entries: Entry[],
  accounts: (Named & { codigo: string })[],
  centers: Named[],
  scope: string,
) {
  const current = new Map<string, number>();
  const previous = new Map<string, number>();
  const categories = new Map<string, number>();
  const costs = new Map<string, number>();
  const plan = new Map(accounts.map((a) => [a.id, a]));
  const add = (map: Map<string, number>, id: string, value: number) =>
    map.set(id, (map.get(id) ?? 0) + value);
  let excluded = 0;
  for (const { mes, contaId, centroCustoId, valor } of entries) {
    if (scope !== "all" && scope !== (centroCustoId ?? "none")) continue;
    const now = mes >= range.start && mes <= range.ate;
    if (!now && (mes < range.de || mes > range.previousEnd)) continue;
    const account = contaId && plan.get(contaId);
    if (!account || !/^[1-6](\.|$)/.test(account.codigo)) {
      excluded++;
      continue;
    }
    add(now ? current : previous, account.id, valor);
    if (now && !account.codigo.startsWith("1")) {
      add(categories, account.id, -valor);
      add(costs, centroCustoId ?? "none", -valor);
    }
  }
  const active = accounts.filter(
    (a) => current.has(a.id) || previous.has(a.id),
  );
  const totals = (map: Map<string, number>) =>
    dre(active.map((a) => ({ codigo: a.codigo, valor: map.get(a.id) ?? 0 })));
  const d = totals(current);
  const before = totals(previous);
  const names = new Map(active.map((a) => [a.id, `${a.codigo} · ${a.nome}`]));
  const lines = layout.map(([id, name, group]) => ({
    id,
    ...line(name, d[id], before[id], d.receitaBruta),
    details: group
      ? active
          .filter((a) => a.codigo.split(".")[0] === group)
          .map((a) =>
            line(
              names.get(a.id) ?? a.nome,
              current.get(a.id) ?? 0,
              previous.get(a.id) ?? 0,
              d.receitaBruta,
            ),
          )
      : null,
  }));
  return {
    headers: range.headers,
    empty: !current.size && !previous.size,
    excluded,
    lines,
    d,
    margins: margens(d),
    categories: ranking(categories, names),
    centers: ranking(costs, new Map(centers.map((c) => [c.id, c.nome]))),
  };
}

/** CSV for Excel (pt-BR: BOM, ";" separator, decimal comma). */
export function csv(data: ReturnType<typeof report>) {
  const decimal = (n: number) => n.toFixed(2).replace(".", ",");
  const percent = (n: number | null) => (n === null ? "" : `${decimal(n)}%`);
  const rows = [
    data.headers,
    ...data.lines.flatMap((l) =>
      [l, ...(l.details ?? [])].map((r) => [
        r.name,
        decimal(r.current / 100),
        percent(r.av),
        decimal(r.previous / 100),
        percent(r.change),
      ]),
    ),
  ];
  const cell = (s: string) => `"${s.replaceAll('"', '""')}"`;
  return `\uFEFF${rows.map((row) => row.map(cell).join(";")).join("\r\n")}`;
}
