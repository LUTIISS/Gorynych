import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { text } from "@/text";

interface StepProps {
  number: number;
  title: ReactNode;
  /** "next" is seen from the beginning, so that nobody wonders how much there is to do. */
  state?: "now" | "done" | "next";
  children?: ReactNode;
}

/** One thing to do of several, in a numbered list. */
export function Step({ number, title, state = "now", children }: StepProps) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-full text-small font-medium tabular-nums",
          state === "done" ? "bg-success-tint text-success" : "bg-raised text-soft-foreground",
        )}
      >
        {state === "done" ? <Check className="size-3.5" /> : number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className={cn("font-medium", state !== "now" && "font-normal text-muted-foreground")}>
          {title}
          {state === "done" ? <span className="sr-only">. {text.common.ready}</span> : null}
        </p>
        {children}
      </div>
    </li>
  );
}
