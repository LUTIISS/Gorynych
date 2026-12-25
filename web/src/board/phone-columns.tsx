import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAddress } from "@/lib/address";
import { cn } from "@/lib/cn";
import { KeptScroll } from "./kept-scroll";

export interface PhoneColumn<C extends string> {
  id: C;
  name: string;
  size: number;
  /** Before the name. */
  mark?: ReactNode;
  /** Somebody waits there. */
  needs?: boolean;
}

interface PhoneColumnsProps<C extends string> {
  label: string;
  columns: PhoneColumn<C>[];
  /** Where one looks first when the address does not say it. */
  usual: C;
  children(column: C): ReactNode;
}

/** One column at a time, and the next one with a swipe or by its name. */
export function PhoneColumns<C extends string>({ label, columns, usual, children }: PhoneColumnsProps<C>) {
  const { get, set } = useAddress();
  const view = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const wanted = columns.find(({ id }) => id === get("column"))?.id;
  // Once, when the page opens: later the columns may fill and empty, and nobody is carried away from what they read.
  const [first] = useState(() => wanted ?? usual);
  const [last, setCurrent] = useState<C>(first);
  const ids = columns.map(({ id }) => id);
  // A column can go away with its last card.
  const current = ids.includes(last) ? last : (ids[0] ?? last);

  const goTo = (column: C, behavior: ScrollBehavior) => {
    const box = view.current;
    box?.scrollTo({ left: Math.max(0, ids.indexOf(column)) * box.clientWidth, behavior });
  };
  useLayoutEffect(() => goTo(first, "instant"), [first]);

  // The name of the column that is read stays in sight.
  useEffect(() => {
    names.current?.querySelector(`[data-name="${CSS.escape(current)}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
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
        aria-label={label}
        className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto overscroll-x-contain border-b px-3 py-1.5"
      >
        {columns.map(({ id, name, size, mark, needs }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            data-name={id}
            aria-selected={current === id}
            aria-controls={`column-${id}`}
            onClick={() => goTo(id, "smooth")}
            className={cn(
              "flex h-control shrink-0 items-center gap-1.5 rounded-lg px-3 text-small font-medium text-muted-foreground",
              "transition-colors duration-150 aria-selected:bg-raised aria-selected:text-foreground",
              needs && "text-warning aria-selected:text-warning",
            )}
          >
            {mark}
            {name}
            <span className="font-normal tabular-nums">{size}</span>
          </button>
        ))}
      </div>
      <div
        ref={view}
        onScroll={(event) => {
          const { scrollLeft, clientWidth } = event.currentTarget;
          const next = ids[Math.round(scrollLeft / Math.max(1, clientWidth))];
          if (next && next !== current) setCurrent(next);
        }}
        className="no-scrollbar flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain"
      >
        {ids.map((id) => (
          <div
            key={id}
            id={`column-${id}`}
            role="tabpanel"
            aria-labelledby={`tab-${id}`}
            data-column={id}
            // What is not on the screen is not reached with the keyboard or by the voice either.
            inert={current !== id}
            className="flex w-full shrink-0 snap-center snap-always flex-col px-2.5 pt-3"
          >
            {/* Boards that were made from the same template have the same columns */}
            <KeptScroll of={`${label} ${id}`}>{children(id)}</KeptScroll>
          </div>
        ))}
      </div>
    </>
  );
}
