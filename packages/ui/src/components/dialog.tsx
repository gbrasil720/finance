import * as Primitive from "@radix-ui/react-dialog";
import type { ComponentProps } from "react";
export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogTitle = Primitive.Title;
export const DialogDescription = Primitive.Description;
export function DialogContent(props: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="bg-foreground/40 fixed inset-0 z-40" />
      <Primitive.Content data-slot="dialog-content" {...props} />
    </Primitive.Portal>
  );
}
