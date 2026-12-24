import type { ReactNode } from "react";
import type { LimitWindow } from "@/api/types";
import { cn } from "@/lib/cn";
import { type Level, levelOf, percentOf, resetWords } from "@/lib/limits";
import { text } from "@/text";

const barColors: Record<Level, string> = { normal: "bg-bar", high: "bg-warning-mark", full: "bg-danger-mark" };
const textColors: Record<Level, string> = { normal: "text-foreground", high: "text-warning", full: "text-danger" };

export function Percent({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("font-medium tabular-nums", textColors[levelOf(value)], className)}>
      {text.common.percent(value)}
    </span>
  );
}

/** The length says it, and the colour says it once more. */
export function Bar({ percent, className }: { percent: number; className?: string }) {
  return (
    <span className={cn("block overflow-hidden rounded-full bg-track", className)}>
      <span
        className={cn("block h-full rounded-full transition-[width] duration-300", barColors[levelOf(percent)])}
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}

interface LimitBarsProps {
  limits: LimitWindow[];
  now: number;
  className?: string;
  /** More about a window, where there is room for it: at the end of the last line, and below. */
  more?(window: LimitWindow): { beside: ReactNode; below: ReactNode } | undefined;
}

/** Each window of an account: how much is spent and when it starts anew. */
export function LimitBars({ limits, now, className, more }: LimitBarsProps) {
  return (
    <ul className={cn("flex flex-col gap-3 text-small", className)}>
      {limits.map((window) => {
        const percent = percentOf(window);
        const own = more?.(window);
        return (
          <li key={window.key}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-soft-foreground">{window.label}</span>
              <Percent value={percent} />
            </div>
            <Bar percent={percent} className="my-1 h-1.5" />
            <p className="flex justify-between gap-3 text-muted-foreground tabular-nums">
              {resetWords(window, now)}
              {own ? <span className="ms-auto">{own.beside}</span> : null}
            </p>
            {own?.below}
          </li>
        );
      })}
    </ul>
  );
}
