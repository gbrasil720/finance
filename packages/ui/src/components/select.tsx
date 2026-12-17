import { Select as Primitive } from "@base-ui/react/select";
import { cn } from "@gestor-financeiro/ui/lib/utils";
import { Check, ChevronDown } from "lucide-react";
import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useState,
} from "react";

type ItemProps = { value: string; children: ReactNode };

export function Select({
  children,
  placeholder,
  "aria-label": label,
  onValueChange,
  icon,
  trailing,
  popupClassName,
  ...props
}: Omit<Primitive.Root.Props<string>, "onValueChange" | "items"> & {
  placeholder?: string;
  /** Leading glyph, kept when the trigger is too narrow for the value. */
  icon?: ReactNode;
  /** After the value, before the chevron (a status mark). */
  trailing?: ReactNode;
  popupClassName?: string;
  "aria-label"?: string;
  onValueChange?: (value: string) => void;
}) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  // Base UI shows the raw value unless it knows each item's label.
  const items = Children.toArray(children)
    .filter((c): c is ReactElement<ItemProps> => isValidElement(c))
    .map((c) => ({ value: c.props.value, label: c.props.children }));
  return (
    <Primitive.Root
      {...props}
      items={items}
      onValueChange={(value) => value !== null && onValueChange?.(value)}
    >
      <Primitive.Trigger
        ref={setTrigger}
        aria-label={label}
        data-slot="select-trigger"
        className="flex items-center justify-between gap-2 text-left [&>span:first-of-type]:flex-1 [&>span:first-of-type]:truncate"
      >
        {icon}
        <Primitive.Value placeholder={placeholder} />
        {trailing}
        <Primitive.Icon render={<ChevronDown className="size-4 shrink-0" />} />
      </Primitive.Trigger>
      <Primitive.Portal
        container={
          trigger?.closest<HTMLElement>('[data-slot="sheet-content"]') ??
          undefined
        }
      >
        <Primitive.Positioner
          sideOffset={4}
          alignItemWithTrigger={false}
          className="z-50"
        >
          <Primitive.Popup
            data-slot="select-popup"
            className={cn(
              "bg-popover text-popover-foreground max-h-(--available-height) w-(--anchor-width) overflow-y-auto rounded-lg border p-1 shadow-md",
              popupClassName,
            )}
          >
            {children}
          </Primitive.Popup>
        </Primitive.Positioner>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
export function SelectItem({ children, ...props }: Primitive.Item.Props) {
  return (
    <Primitive.Item
      className="data-highlighted:bg-accent data-highlighted:text-accent-foreground flex cursor-pointer items-center justify-between gap-1 rounded-md px-2 py-2 text-sm break-words outline-none"
      {...props}
    >
      <Primitive.ItemText>{children}</Primitive.ItemText>
      <Primitive.ItemIndicator>
        <Check className="size-4" />
      </Primitive.ItemIndicator>
    </Primitive.Item>
  );
}
