import { Dialog as Primitive } from "@base-ui/react/dialog";
export const Sheet = Primitive.Root;
export const SheetTrigger = Primitive.Trigger;
export const SheetTitle = Primitive.Title;
export const SheetClose = Primitive.Close;
export function SheetContent(props: Primitive.Popup.Props) {
  return (
    <Primitive.Portal>
      <Primitive.Backdrop className="bg-foreground/40 fixed inset-0 z-40" />
      <Primitive.Popup data-slot="sheet-content" {...props} />
    </Primitive.Portal>
  );
}
