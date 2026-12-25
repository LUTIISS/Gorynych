import { Check, Ellipsis, Minus, X } from "lucide-react";
import { cn } from "@/lib/cn";

/** How a step has ended. The words say it as well: a colour alone would tell some people nothing. */
export type State = "good" | "bad" | "going" | "unknown";

const signs = {
  good: { Icon: Check, look: "text-success" },
  bad: { Icon: X, look: "text-danger" },
  going: { Icon: Ellipsis, look: "text-muted-foreground animate-breathe" },
  unknown: { Icon: Minus, look: "text-muted-foreground" },
} as const;

/** One thing that was checked. */
export function Step({ state, children }: { state: State; children: string }) {
  const { Icon, look } = signs[state];
  return (
    <li className="flex gap-2.5">
      {/* In the middle of the first line, whatever the size of the words */}
      <span aria-hidden="true" className="flex h-[1lh] shrink-0 items-center">
        <Icon className={cn("size-4", look)} />
      </span>
      <span className={cn("min-w-0", state === "unknown" && "text-muted-foreground")}>{children}</span>
    </li>
  );
}
