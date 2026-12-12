import { useQueryClient } from "@tanstack/react-query";
import { client } from "@/utils/orpc";
export const api = client.pagar;
export type Bill = Awaited<ReturnType<typeof api.listar>>[number];
export type Props = {
  company: string;
  write: boolean;
  edit: boolean;
  approve: boolean;
  admin: boolean;
};
export function total(rows: Bill[]) {
  return rows.reduce((sum, row) => sum + row.valor, 0);
}
export function decimal(value: number) {
  return (value / 100).toFixed(2).replace(".", ",");
}
export function useRefresh(company: string) {
  const cache = useQueryClient();
  return () =>
    Promise.all(
      ["pagar", "tesouraria"].map((key) =>
        cache.invalidateQueries({ queryKey: [key, company] }),
      ),
    );
}
