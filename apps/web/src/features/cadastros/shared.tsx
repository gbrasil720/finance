import { Checkbox } from "@gestor-financeiro/ui/components/checkbox";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useQueryClient } from "@tanstack/react-query";

export { Footer, Modal } from "../company/modal";

import { client } from "@/utils/orpc";

export const api = client.cadastros;
export type Props = { edit: boolean; company: string };
export function useRefresh(company: string) {
  const cache = useQueryClient();
  return () => cache.invalidateQueries({ queryKey: ["cadastros", company] });
}
export function Inactive({
  value,
  change,
}: {
  value: boolean;
  change: (value: boolean) => void;
}) {
  return (
    <Label className="grid-flow-col items-center">
      <Checkbox checked={value} onCheckedChange={change} />
      Mostrar inativos
    </Label>
  );
}
export function formatDocument(value: string | null | undefined) {
  return (
    value
      ?.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")
      // CNPJ may carry letters in its first 12 positions (IN RFB 2.229/2024).
      .replace(
        /^([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})(\d{2})$/,
        "$1.$2.$3/$4-$5",
      ) ?? ""
  );
}
