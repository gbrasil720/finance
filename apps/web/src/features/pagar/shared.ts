import { useQueryClient } from "@tanstack/react-query";
import { client } from "@/utils/orpc";
export const api = client.pagar;
export type Bill = Awaited<ReturnType<typeof api.listar>>[number];
export type Natureza = "pagar" | "receber";
export const billConfig = {
  pagar: {
    api: client.pagar,
    settle: client.pagar.pagar,
    action: "Pagar",
    noun: "pagamento",
    role: "fornecedor",
    person: "Fornecedor",
  },
  receber: {
    api: client.receber,
    settle: client.receber.receber,
    action: "Receber",
    noun: "recebimento",
    role: "cliente",
    person: "Cliente",
  },
} as const;
export type Props = {
  natureza: Natureza;
  companyName: string;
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
export function useRefresh(company: string, natureza: Natureza) {
  const cache = useQueryClient();
  return () =>
    Promise.all(
      [natureza, "tesouraria"].map((key) =>
        cache.invalidateQueries({ queryKey: [key, company] }),
      ),
    );
}
