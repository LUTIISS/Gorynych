import { Tooltip } from "radix-ui";
import type { ReactNode } from "react";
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
  /** How to do it without the mouse, ready to be shown. */
  keys?: string;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactNode;
}

/** What an icon does, in words, and the keys for it. A finger does not hover, so there is none on a touch screen. */
export function Tip({ label, keys, side = "bottom", children }: TipProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        asChild
        // The button has this name already. Told twice, it is only noise.
        aria-describedby={undefined}
        onFocus={(event) => {
          // A dialog that closes gives the focus back, and that is no question about what the button does.
          if (!event.currentTarget.matches(":focus-visible")) event.preventDefault();
        }}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={keepOff(8)}
          className="pointer-events-none flex max-w-popup items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 text-small shadow-soft select-none data-[state=delayed-open]:animate-pop-in pointer-coarse:hidden"
        >
          {label}
          {keys ? <Keys>{keys}</Keys> : null}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function Keys({ children }: { children: string }) {
  return <kbd className="shrink-0 font-sans text-small text-muted-foreground tabular-nums">{children}</kbd>;
}
