import { Button } from "@gestor-financeiro/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@gestor-financeiro/ui/components/dialog";
import { type ReactNode, useState } from "react";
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
  // Stay mounted until the exit transition ends; the parent unmounts us then.
  const [open, setOpen] = useState(true);
  // Opened from state, not a DialogTrigger: hand focus back to the opener.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) setOpen(false);
      }}
      onOpenChangeComplete={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        className="workspace modal"
        finalFocus={() => (opener?.isConnected ? opener : true)}
      >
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
