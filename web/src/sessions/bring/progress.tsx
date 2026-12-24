import { cn } from "@/lib/cn";

interface ProgressProps {
  done: number;
  /** Zero while nobody knows it yet. */
  total: number;
  /** Without one it is only to be seen: the words beside it say the same. */
  label?: string;
  className?: string;
}

/** How far something is that takes a while. As long as nobody knows how much there is, it only moves. */
export function Progress({ done, total, label, className }: ProgressProps) {
  const isKnown = total > 0;
  return (
    <div
      role={label ? "progressbar" : undefined}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label && isKnown ? total : undefined}
      aria-valuenow={label && isKnown ? done : undefined}
      className={cn("h-1 overflow-hidden rounded-full bg-track", className)}
    >
      <div
        className={cn("h-full rounded-full bg-bar", isKnown ? "transition-[width] duration-300" : "w-1/4 animate-pulse")}
        style={isKnown ? { width: `${(done / total) * 100}%` } : undefined}
      />
    </div>
  );
}
