import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Both sides of the page. Every column has it outside its own width, so their edges fall on one line. */
export const GUTTER = "px-2 md:px-6";

/** Stands at the bottom, above the keyboard and the home bar. What scrolls under it fades out first. */
export function Dock({ children }: { children: ReactNode }) {
  return (
    <div
      className={cn(
        "above-home-bar relative shrink-0 keyboard:pb-2 answering:hidden",
        "before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6",
        "before:bg-linear-to-t before:from-background before:to-transparent",
        GUTTER,
      )}
    >
      <div className="mx-auto flex max-w-read flex-col gap-2">{children}</div>
    </div>
  );
}
