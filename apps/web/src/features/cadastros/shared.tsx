import { Button } from "@gestor-financeiro/ui/components/button";
import { Checkbox } from "@gestor-financeiro/ui/components/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@gestor-financeiro/ui/components/dialog";
import { Label } from "@gestor-financeiro/ui/components/label";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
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
export function Modal({
  title,
  close,
  busy,
  children,
}: {
  title: string;
  close: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="workspace modal">
        <DialogTitle>{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Footer({
  busy,
  label = "Salvar",
}: {
  busy: boolean;
  label?: string;
}) {
  return (
    <div className="line">
      <DialogClose
        disabled={busy}
        render={<Button type="button" variant="outline" />}
      >
        Cancelar
      </DialogClose>
      <Button type="submit" disabled={busy}>
        {busy ? "Aguarde…" : label}
      </Button>
    </div>
  );
}

export function formatDocument(value: string | null | undefined) {
  return (
    value
      ?.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")
      .replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") ?? ""
  );
}
