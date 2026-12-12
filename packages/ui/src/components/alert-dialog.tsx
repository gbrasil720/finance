import * as Primitive from "@radix-ui/react-alert-dialog";
import type { ComponentProps } from "react";
export const AlertDialog = Primitive.Root;
export const AlertDialogTrigger = Primitive.Trigger;
export const AlertDialogTitle = Primitive.Title;
export const AlertDialogDescription = Primitive.Description;
export const AlertDialogAction = Primitive.Action;
export const AlertDialogCancel = Primitive.Cancel;
export function AlertDialogContent(
  props: ComponentProps<typeof Primitive.Content>,
) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="bg-foreground/40 fixed inset-0 z-40" />
      <Primitive.Content data-slot="alert-dialog-content" {...props} />
    </Primitive.Portal>
  );
}
