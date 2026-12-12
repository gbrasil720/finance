import { useQueryClient } from "@tanstack/react-query";
import { client } from "@/utils/orpc";
export const api = client.conciliacao;
export type Pending = Awaited<ReturnType<typeof api.pendentes>>;
export type Line = Pending["linhas"][number];
export type Context = { company: string; contaId: string; write: boolean };
export function useSync({ company, contaId }: Context) {
  const cache = useQueryClient();
  return async (balance = false) => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: ["conciliacao", company, contaId] }),
      balance && cache.invalidateQueries({ queryKey: ["tesouraria", company] }),
    ]);
  };
}
export function total(rows: { valor: number }[]) {
  return rows.reduce((sum, row) => sum + row.valor, 0);
}
