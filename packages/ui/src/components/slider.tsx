"use client";
import { Slider as Primitive } from "@base-ui/react/slider";
import { cn } from "@gestor-financeiro/ui/lib/utils";
export function Slider({ className, ...props }: Primitive.Root.Props<number>) {
  return (
    <Primitive.Root
      data-slot="slider"
      className={cn("w-full", className)}
      {...props}
    >
      <Primitive.Control className="flex h-8 w-full touch-none items-center">
        <Primitive.Track className="bg-muted relative h-1.5 w-full rounded-full">
          <Primitive.Indicator className="bg-primary rounded-full" />
          <Primitive.Thumb
            getAriaLabel={() => props["aria-label"] ?? ""}
            className="border-primary bg-background size-4 rounded-full border-2 focus-visible:ring-2"
          />
        </Primitive.Track>
      </Primitive.Control>
    </Primitive.Root>
  );
}
