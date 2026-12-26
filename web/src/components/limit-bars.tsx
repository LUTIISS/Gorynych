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
  /** When it starts anew stands beside its name, as long as both have room there. */
  tight?: boolean;
}

/** Each window of an account: how much is spent and when it starts anew. */
export function LimitBars({ limits, now, className, more, tight }: LimitBarsProps) {
  return (
    <ul className={cn("flex flex-col gap-3 text-small", className)}>
      {limits.map((window) => {
        const percent = percentOf(window);
        const own = more?.(window);
        const resets = resetWords(window, now);
        return (
          <li key={window.key}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 flex-wrap gap-x-2 text-soft-foreground">
                {window.label}
                {tight && resets ? <span className="text-muted-foreground tabular-nums">{resets}</span> : null}
              </span>
              <Percent value={percent} />
            </div>
            <Bar percent={percent} className={cn("h-1.5", tight ? "mt-1" : "my-1")} />
            {tight ? null : (
              <p className="flex justify-between gap-3 text-muted-foreground tabular-nums">
                {resets}
                {own ? <span className="ms-auto">{own.beside}</span> : null}
              </p>
            )}
            {own?.below}
          </li>
        );
      })}
    </ul>
  );
}
