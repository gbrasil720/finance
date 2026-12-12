import { Button } from "@gestor-financeiro/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@gestor-financeiro/ui/components/dialog";
import type { ReactNode } from "react";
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
