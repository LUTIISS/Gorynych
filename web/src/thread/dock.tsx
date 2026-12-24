import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Both sides of the page. Every column has it outside its own width, so their edges fall on one line. */
export const GUTTER = "px-2 md:px-6";

/**
 * Stands at the bottom, above the keyboard and the home bar. What scrolls under it fades out first. Beside the field there is room for
 * the drawing of a theme, as soon as it is wide enough to be more than a scrap.
 */
export function Dock({ children }: { children: ReactNode }) {
  return (
    <div
      className={cn(
        "theme-fade above-home-bar @container/dock relative shrink-0 keyboard:pb-2 answering:hidden",
        GUTTER,
      )}
    >
      <span aria-hidden="true" className="theme-shore pointer-events-none absolute inset-x-0 bottom-0 hidden h-28 max-h-full @min-[56rem]/dock:block" />
      <div className="relative mx-auto flex max-w-read flex-col gap-2">{children}</div>
    </div>
  );
}
