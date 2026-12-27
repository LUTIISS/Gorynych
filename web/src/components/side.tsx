import { type HTMLAttributes, type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { text } from "@/text";

const STEP = 16;

interface Pull {
  width: number;
  least: number;
  most: number;
  /** Where the edge goes when it gets wider. */
  grows: "left" | "right";
  onWidth(width: number): void;
  /** As wide as before anybody has pulled it. */
  onUsual(): void;
}

/**
 * A width that is changed with a hand at the edge, or with the arrows. It is told only when the hand lets go. A double press, or
 * Enter, gives the usual width back.
 */
export function usePull({ width: kept, least, most, grows, onWidth, onUsual }: Pull) {
  const [pulled, setPulled] = useState<number>();
  const from = useRef({ x: 0, width: 0 });
  const within = (width: number) => Math.round(Math.min(most, Math.max(least, width)));
  const width = within(pulled ?? kept);
  const wider = grows === "right" ? 1 : -1;

  const edge: HTMLAttributes<HTMLDivElement> = {
    "aria-valuemin": least,
    "aria-valuemax": most,
    "aria-valuenow": width,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      event.currentTarget.setPointerCapture(event.pointerId);
      from.current = { x: event.clientX, width };
      setPulled(width);
    },
    onPointerMove(event: PointerEvent) {
      if (pulled !== undefined) setPulled(within(from.current.width + (event.clientX - from.current.x) * wider));
    },
    onPointerUp() {
      if (pulled !== undefined && pulled !== kept) onWidth(pulled);
      setPulled(undefined);
    },
    onPointerCancel: () => setPulled(undefined),
    onDoubleClick: onUsual,
    onKeyDown(event: KeyboardEvent) {
      const by = { ArrowRight: STEP, ArrowLeft: -STEP }[event.key];
      if (by === undefined && event.key !== "Enter") return;
      event.preventDefault();
      if (by === undefined) onUsual();
      else onWidth(within(width + by * wider));
    },
  };
  return { width, edge };
}

/** What `usePull` gives belongs to it, and it lies over the edge. */
export function Edge({ className, ...props }: HTMLAttributes<HTMLDivElement> & { "aria-label": string }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title={text.common.edge}
      tabIndex={0}
      className={cn("group/edge absolute inset-y-0 z-10 w-3 cursor-col-resize touch-none outline-none", className)}
      {...props}
    >
      <span className="absolute inset-y-0 start-(--line,50%) w-0.5 -translate-x-1/2 bg-ring opacity-0 transition-opacity duration-150 group-hover/edge:opacity-60 group-focus-visible/edge:opacity-100 group-active/edge:opacity-100" />
    </div>
  );
}

interface SideProps extends Omit<Pull, "grows"> {
  /** What stands there, for those who listen. */
  label: string;
  /** Of the edge that can be pulled. */
  widthLabel: string;
  className?: string;
  children: ReactNode;
}

/** Stands beside the chat, and its left edge can be pulled. */
export function Side({ label, widthLabel, className, children, ...pull }: SideProps) {
  const { width, edge } = usePull({ ...pull, grows: "left" });
  return (
    <aside aria-label={label} style={{ width }} className={cn("relative flex shrink-0 flex-col border-s bg-sidebar", className)}>
      <Edge {...edge} aria-label={widthLabel} className="-start-1.5" />
      {children}
    </aside>
  );
}
