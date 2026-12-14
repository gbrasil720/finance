import { AlertDialog as Primitive } from "@base-ui/react/alert-dialog";
export const AlertDialog = Primitive.Root;
export const AlertDialogTrigger = Primitive.Trigger;
export const AlertDialogTitle = Primitive.Title;
export const AlertDialogDescription = Primitive.Description;
export const AlertDialogClose = Primitive.Close;
export function AlertDialogContent(props: Primitive.Popup.Props) {
  return (
    <Primitive.Portal>
      <Primitive.Backdrop
        forceRender
        data-slot="alert-dialog-backdrop"
        className="bg-foreground/40 fixed inset-0 z-40"
      />
      <Primitive.Popup data-slot="alert-dialog-content" {...props} />
    </Primitive.Portal>
  );
}
