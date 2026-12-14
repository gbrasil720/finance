import { Dialog as Primitive } from "@base-ui/react/dialog";
export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogTitle = Primitive.Title;
export const DialogDescription = Primitive.Description;
export const DialogClose = Primitive.Close;
export function DialogContent(props: Primitive.Popup.Props) {
  return (
    <Primitive.Portal>
      <Primitive.Backdrop
        forceRender
        data-slot="dialog-backdrop"
        className="bg-foreground/40 fixed inset-0 z-40"
      />
      <Primitive.Popup data-slot="dialog-content" {...props} />
    </Primitive.Portal>
  );
}
