import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from "react";
import { cn } from "@/lib/cn";

const STEP = 16;

interface SideProps {
  /** What stands there, for those who listen. */
  label: string;
  /** Of the edge that can be pulled. */
  widthLabel: string;
  width: number;
  least: number;
  most: number;
  onWidth(width: number): void;
  className?: string;
  children: ReactNode;
}

/** Stands beside the chat. Its left edge can be pulled, and the arrows do the same. A width is told only when the hand lets go. */
export function Side({ label, widthLabel, width: kept, least, most, onWidth, className, children }: SideProps) {
  const [pulled, setPulled] = useState<number>();
  const from = useRef({ x: 0, width: 0 });
  const within = (width: number) => Math.round(Math.min(most, Math.max(least, width)));
  const width = within(pulled ?? kept);

  const begin = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    from.current = { x: event.clientX, width };
    setPulled(width);
  };
  const pull = (event: PointerEvent) => {
    if (pulled !== undefined) setPulled(within(from.current.width + from.current.x - event.clientX));
  };
  const end = () => {
    if (pulled !== undefined && pulled !== kept) onWidth(pulled);
    setPulled(undefined);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const by = event.key === "ArrowLeft" ? STEP : event.key === "ArrowRight" ? -STEP : 0;
    if (by === 0) return;
    event.preventDefault();
    onWidth(within(width + by));
  };

  return (
    <aside aria-label={label} style={{ width }} className={cn("relative flex shrink-0 flex-col border-s bg-sidebar", className)}>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={widthLabel}
        aria-valuemin={least}
        aria-valuemax={most}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={begin}
        onPointerMove={pull}
        onPointerUp={end}
        onPointerCancel={() => setPulled(undefined)}
        onKeyDown={onKeyDown}
        className="group/edge absolute inset-y-0 -start-1.5 z-10 w-3 cursor-col-resize touch-none outline-none"
      >
        <span className="absolute inset-y-0 start-1/2 w-0.5 -translate-x-1/2 bg-ring opacity-0 transition-opacity duration-150 group-hover/edge:opacity-60 group-focus-visible/edge:opacity-100 group-active/edge:opacity-100" />
      </div>
      {children}
    </aside>
  );
}
