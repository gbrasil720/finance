import { cn } from "@gestor-financeiro/ui/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { client } from "@/utils/orpc";
import { UserError } from "../company/common";
export const api = client.tesouraria;
export type Account = Awaited<ReturnType<typeof api.conta.listar>>[number];
export const labels = {
  corrente: "Conta corrente",
  poupanca: "Poupança",
  caixa: "Caixa",
  cartao: "Cartão de crédito",
  investimento: "Investimento",
};
export function useRefresh(company: string) {
  const cache = useQueryClient();
  return () => cache.invalidateQueries({ queryKey: ["tesouraria", company] });
}
export function iso(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
export function Money({
  value,
  flow = false,
}: {
  value: number;
  flow?: boolean;
}) {
  return (
    // Amounts break only at the space after "R$", never between digits.
    <span
      className={cn(
        "[overflow-wrap:normal]",
        value < 0 ? "text-destructive" : flow && "text-emerald-700",
      )}
    >
      {flow && value > 0 ? "＋" : ""}
      {currency.format(value / 100)}
    </span>
  );
}
export function cents(raw: string) {
  const parts = /^(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(
    raw.trim(),
  );
  if (!parts) throw new UserError("Informe o valor em reais, como 1.234,56.");
  const value = Number(
    parts[1] + parts[2].replaceAll(".", "") + (parts[3] ?? "").padEnd(2, "0"),
  );
  if (Math.abs(value) > 1_000_000_000_000)
    throw new UserError("Valor acima do limite de R$ 10 bilhões.");
  return value;
}
export type DialogProps = { close: () => void; company: string };
