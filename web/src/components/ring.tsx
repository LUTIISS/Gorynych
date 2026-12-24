import { cn } from "@/lib/cn";

interface RingProps {
  percent: number;
  /** Of the line, in parts of 36 of the whole. */
  width?: number;
  className?: string;
}

/** How much of something has come. */
export function Ring({ percent, width = 2, className }: RingProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" strokeWidth={width} aria-hidden="true" className={cn("-rotate-90", className)}>
      <circle cx="18" cy="18" r="16" className="stroke-track" />
      <circle
        cx="18"
        cy="18"
        r="16"
        pathLength={100}
        strokeDasharray={`${percent} 100`}
        strokeLinecap="round"
        className="stroke-current"
      />
    </svg>
  );
}
