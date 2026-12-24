import { Slot, Tooltip } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { keepOff } from "@/lib/windows";

/** Around the whole page: after the first one the next come without waiting. */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={450} skipDelayDuration={250}>
      {children}
    </Tooltip.Provider>
  );
}

interface TipProps {
  /** The same as the name of the button: a tooltip is only for those who point with a mouse. */
  label: string;
  /** What else there is to know, in a line of its own. */
  more?: string;
  /** How to do it without the mouse, ready to be shown. */
  keys?: string;
  side?: "top" | "right" | "bottom" | "left";
  /** Its neighbours have hints as well: this one goes with the pointer, so that the next can come at once. */
  inRow?: boolean;
  children: ReactNode;
}

/** What an icon does, in words, and the keys for it. A finger does not hover, so there is none on a touch screen. */
export function Tip({ label, more, keys, side = "bottom", inRow, children }: TipProps) {
  return (
    <Tooltip.Root disableHoverableContent={inRow}>
      <Tooltip.Trigger
        asChild
        onFocus={(event) => {
          // A dialog that closes gives the focus back, and that is no question about what the button does.
          if (!event.currentTarget.matches(":focus-visible")) event.preventDefault();
        }}
      >
        <ToldOnce>{children}</ToldOnce>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={keepOff(8)}
          className="pointer-events-none flex max-w-popup items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 text-small shadow-soft select-none data-[state=delayed-open]:animate-pop-in pointer-coarse:hidden"
        >
          {more ? (
            <span className="min-w-0">
              <span className="block font-medium">{label}</span>
              <span className="block text-muted-foreground tabular-nums">{more}</span>
            </span>
          ) : (
            label
          )}
          {keys ? <Keys>{keys}</Keys> : null}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** Radix describes the button by its hint. But the button has this name already, and told twice it is only noise. */
function ToldOnce({ "aria-describedby": _hint, ...props }: ComponentProps<typeof Slot.Root>) {
  return <Slot.Root {...props} />;
}

export function Keys({ children }: { children: string }) {
  return <kbd className="shrink-0 font-sans text-small text-muted-foreground tabular-nums">{children}</kbd>;
}
