import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAddress } from "@/lib/address";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { type Cards, type Column, columns, sizeOf } from "./columns";
import { KeptScroll } from "./kept-scroll";

/** Where one looks first: somebody waits, something is new, something goes on. */
const byWeight: readonly Column[] = ["needs", "review", "work", "queue", "done"];

interface PhoneColumnsProps {
  cards: Cards;
  children(column: Column): ReactNode;
}

/** One column at a time, and the next one with a swipe or by its name. */
export function PhoneColumns({ cards, children }: PhoneColumnsProps) {
  const { get, set } = useAddress();
  const view = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const wanted = columns.find((column) => column === get("column"));
  // Once, when the page opens: later the columns may fill and empty, and nobody is carried away from what they read.
  const [first] = useState(() => wanted ?? byWeight.find((column) => sizeOf(cards, column) > 0) ?? "queue");
  const [current, setCurrent] = useState<Column>(first);

  const goTo = (column: Column, behavior: ScrollBehavior) => {
    const box = view.current;
    box?.scrollTo({ left: columns.indexOf(column) * box.clientWidth, behavior });
  };
  useLayoutEffect(() => goTo(first, "instant"), [first]);

  // The name of the column that is read stays in sight.
  useEffect(() => {
    names.current?.querySelector(`[data-name=${current}]`)?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current]);

  // The address follows when the swipe has come to its end: Safari allows only so many changes of it in a while.
  useEffect(() => {
    if (current === (wanted ?? first)) return;
    const timer = setTimeout(() => set({ column: current }), 400);
    return () => clearTimeout(timer);
  }, [current, wanted, first, set]);

  return (
    <>
      <div
        ref={names}
        role="tablist"
        aria-label={text.board.title}
        className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto overscroll-x-contain border-b px-3 py-1.5"
      >
        {columns.map((column) => {
          const size = sizeOf(cards, column);
          const needs = column === "needs" && size > 0;
          return (
            <button
              key={column}
              type="button"
              role="tab"
              id={`tab-${column}`}
              data-name={column}
              aria-selected={current === column}
              aria-controls={`column-${column}`}
              onClick={() => goTo(column, "smooth")}
              className={cn(
                "flex h-control shrink-0 items-center gap-1.5 rounded-lg px-3 text-small font-medium text-muted-foreground",
                "transition-colors duration-150 aria-selected:bg-raised aria-selected:text-foreground",
                needs && "text-warning aria-selected:text-warning",
              )}
            >
              {text.board.columns[column]}
              <span className="font-normal tabular-nums">{size}</span>
            </button>
          );
        })}
      </div>
      <div
        ref={view}
        onScroll={(event) => {
          const { scrollLeft, clientWidth } = event.currentTarget;
          const next = columns[Math.round(scrollLeft / Math.max(1, clientWidth))];
          if (next && next !== current) setCurrent(next);
        }}
        className="no-scrollbar flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain"
      >
        {columns.map((column) => (
          <div
            key={column}
            id={`column-${column}`}
            role="tabpanel"
            aria-labelledby={`tab-${column}`}
            data-column={column}
            // What is not on the screen is not reached with the keyboard or by the voice either.
            inert={current !== column}
            className="flex w-full shrink-0 snap-center snap-always flex-col px-2.5 pt-3"
          >
            <KeptScroll of={column}>{children(column)}</KeptScroll>
          </div>
        ))}
      </div>
    </>
  );
}
