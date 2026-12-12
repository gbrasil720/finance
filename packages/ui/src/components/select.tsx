import * as Primitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { type ComponentProps, useState } from "react";

export function Select({
  children,
  placeholder,
  "aria-label": label,
  ...props
}: ComponentProps<typeof Primitive.Root> & {
  placeholder?: string;
  "aria-label"?: string;
}) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  return (
    <Primitive.Root {...props}>
      <Primitive.Trigger
        ref={setTrigger}
        aria-label={label}
        data-slot="select-trigger"
        className="flex items-center justify-between gap-2 text-left [&>span:first-child]:truncate"
      >
        <Primitive.Value placeholder={placeholder} />
        <Primitive.Icon asChild>
          <ChevronDown className="size-4 shrink-0" />
        </Primitive.Icon>
      </Primitive.Trigger>
      <Primitive.Portal
        container={trigger?.closest<HTMLElement>('[data-slot="sheet-content"]')}
      >
        <Primitive.Content
          position="popper"
          sideOffset={4}
          className="bg-popover text-popover-foreground z-50 max-h-(--radix-select-content-available-height) w-(--radix-select-trigger-width) overflow-hidden rounded-lg border shadow-md"
        >
          <Primitive.Viewport className="p-1">{children}</Primitive.Viewport>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
export function SelectItem({
  children,
  ...props
}: ComponentProps<typeof Primitive.Item>) {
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
