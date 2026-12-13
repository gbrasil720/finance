export const months = "Jan Fev Mar Abr Mai Jun Jul Ago Set Out Nov Dez".split(
  " ",
);
export type Item = { contaId: string; mes: number; valor: number };
type Account = { id: string; codigo: string; nome: string; ativo: boolean };
export type Data = { contas: Account[]; orcado: Item[]; realizado: Item[] };
export function spread(total: number) {
  return months.map((_, i) => Math.floor(total / 12) + Number(i < total % 12));
}
export function budget(data: Data, edits: Item[] = []) {
  const total = { plan: spread(0), actual: spread(0) };
  const rows = data.contas.map((a) => ({
    ...a,
    plan: spread(0),
    actual: spread(0),
    parent: false,
    depth: a.codigo.split(".").length - 1,
  }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const byCode = new Map(rows.map((r) => [r.codigo, r]));
  for (const [key, items] of [
    ["plan", data.orcado],
    ["actual", data.realizado],
  ] as const) {
    for (const item of items) {
      const row = byId.get(item.contaId);
      if (row)
        row[key][item.mes - 1] = (row[key][item.mes - 1] ?? 0) + item.valor;
    }
  }
  for (const item of edits) {
    const row = byId.get(item.contaId);
    if (row) row.plan[item.mes - 1] = item.valor;
  }
  // Roll up once, from the deepest accounts to the nearest existing ancestor.
  for (const row of rows.sort((a, b) => b.depth - a.depth)) {
    const parts = row.codigo.split(".");
    let parent: (typeof rows)[number] | undefined;
    while (parts.length > 1 && !parent) {
      parts.pop();
      parent = byCode.get(parts.join("."));
    }
    if (parent) parent.parent = true;
    const target = parent ?? total;
    for (const key of ["plan", "actual"] as const) {
      row[key].forEach((value, i) => {
        target[key][i] = (target[key][i] ?? 0) + value;
      });
    }
  }
  rows.sort((a, b) =>
    a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }),
  );
  return { rows, total };
}
export function sum(values: number[]) {
  return values.reduce((a, b) => a + b, 0);
}
export function compare(
  row: { plan: number[]; actual: number[]; codigo?: string },
  month: number,
  ytd: boolean,
) {
  const amount = (values: number[]) =>
    sum(values.slice(ytd ? 0 : month - 1, month));
  const plan = amount(row.plan);
  const actual = amount(row.actual);
  const delta = actual - plan;
  const pct = plan ? (delta / plan) * 100 : null;
  const adverse = row.codigo?.startsWith("1") ? delta < 0 : delta > 0;
  const significant = delta !== 0 && (pct === null || Math.abs(pct) >= 10);
  return {
    plan,
    actual,
    delta,
    pct,
    tone: row.codigo && significant ? (adverse ? "bad" : "good") : "",
  };
}
