import { Combobox as Primitive } from "@base-ui/react/combobox";
import { Check } from "lucide-react";
import { useState } from "react";

type Item = { value: string; label: string };

/** Select with a search box: one value out of a long list. */
export function Combobox({
  items,
  value,
  onValueChange,
  placeholder,
  empty = "Nada encontrado",
  "aria-label": label,
}: {
  items: Item[];
  value: string | null;
  onValueChange: (value: string | null) => void;
  placeholder?: string;
  empty?: string;
  "aria-label"?: string;
}) {
  const [input, setInput] = useState<HTMLInputElement | null>(null);
  return (
    <Primitive.Root
      items={items}
      value={items.find((i) => i.value === value) ?? null}
      onValueChange={(item) => onValueChange(item?.value ?? null)}
      itemToStringLabel={(item) => item.label}
      isItemEqualToValue={(a, b) => a.value === b.value}
    >
      <Primitive.Input
        ref={setInput}
        aria-label={label}
        placeholder={placeholder}
        data-slot="combobox-input"
      />
      {/* Inside a sheet, like Select: the popup stays in its layer. */}
      <Primitive.Portal
        container={
          input?.closest<HTMLElement>('[data-slot="sheet-content"]') ??
          undefined
        }
      >
        <Primitive.Positioner sideOffset={4} className="z-50">
          <Primitive.Popup
            data-slot="combobox-popup"
            className="bg-popover text-popover-foreground max-h-[min(var(--available-height),20rem)] w-(--anchor-width) overflow-y-auto rounded-lg border p-1 shadow-md"
          >
            <Primitive.Empty className="text-muted-foreground px-2 py-2 text-sm empty:hidden">
              {empty}
            </Primitive.Empty>
            <Primitive.List>
              {(item: Item) => (
                <Primitive.Item
                  key={item.value}
                  value={item}
                  className="data-highlighted:bg-accent data-highlighted:text-accent-foreground flex cursor-pointer items-center justify-between gap-1 rounded-md px-2 py-2 text-sm break-words outline-none"
                >
                  {item.label}
                  <Primitive.ItemIndicator>
                    <Check className="size-4 shrink-0" />
                  </Primitive.ItemIndicator>
                </Primitive.Item>
              )}
            </Primitive.List>
          </Primitive.Popup>
        </Primitive.Positioner>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
