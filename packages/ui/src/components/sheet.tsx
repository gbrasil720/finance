import { Drawer as Primitive } from "@base-ui/react/drawer";
// A side sheet the user can also flick back toward the edge it came from.
export function Sheet(props: Primitive.Root.Props) {
  return <Primitive.Root swipeDirection="left" {...props} />;
}
export const SheetTrigger = Primitive.Trigger;
export const SheetTitle = Primitive.Title;
export const SheetClose = Primitive.Close;
export function SheetContent(props: Primitive.Popup.Props) {
  return (
    <Primitive.Portal>
      <Primitive.Backdrop
        data-slot="sheet-backdrop"
        className="bg-foreground/40 fixed inset-0 z-40"
      />
      <Primitive.Viewport>
        <Primitive.Popup data-slot="sheet-content" {...props} />
      </Primitive.Viewport>
    </Primitive.Portal>
  );
}
