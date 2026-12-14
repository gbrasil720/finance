"use client";

import { Accordion as Primitive } from "@base-ui/react/accordion";
import { cn } from "@gestor-financeiro/ui/lib/utils";
import { Plus } from "lucide-react";

const Accordion = Primitive.Root;
function AccordionItem(props: Primitive.Item.Props) {
  return <Primitive.Item data-slot="accordion-item" {...props} />;
}
function AccordionTrigger({
  children,
  className,
  ...props
}: Primitive.Trigger.Props) {
  return (
    <Primitive.Header className="flex">
      <Primitive.Trigger
        data-slot="accordion-trigger"
        className={cn(
          "focus-visible:outline-ring flex flex-1 items-center justify-between gap-3 text-left [&[aria-expanded=true]>svg]:rotate-45",
          className,
        )}
        {...props}
      >
        {children}
        <Plus className="size-5 shrink-0 transition-transform duration-200 ease-(--ease-out)" />
      </Primitive.Trigger>
    </Primitive.Header>
  );
}
function AccordionContent(props: Primitive.Panel.Props) {
  return (
    <Primitive.Panel
      data-slot="accordion-content"
      className="h-(--accordion-panel-height) overflow-hidden transition-[height] duration-200 ease-(--ease-out) data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none"
      {...props}
    />
  );
}

export { Accordion, AccordionContent, AccordionItem, AccordionTrigger };
