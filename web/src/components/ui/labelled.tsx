import { type ReactNode, useId } from "react";
import { cn } from "@/lib/cn";

/** A quiet name over a select, and over whatever else has no label of its own. */
export function Labelled({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span id={id} className="text-small text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}
