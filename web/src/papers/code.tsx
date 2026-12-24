import { memo, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import type { Piece, Tone } from "./colours";
import type { OpenPaper } from "./desk";
import { Foot, useSelectedIn } from "./foot";
import { useMayPull } from "./pull";
import { useColours } from "./use-colours";
import { type ReadPlace, useReadPlace } from "./use-read-place";

const styles: Record<Tone, string> = {
  word: "text-code-word",
  string: "text-code-string",
  number: "text-code-number",
  name: "text-code-name",
  type: "text-code-type",
  note: "text-muted-foreground",
  added: "bg-success-tint text-success",
  removed: "bg-danger-tint text-danger",
};

/** So many lines are drawn together. A program of ten thousand lines is a hundred of them, and a few are in sight. */
const TOGETHER = 100;
/** What stands in one line of a packed script nobody reads to its end, and it would stop the page. */
const LONGEST_LINE = 4000;

interface CodeViewProps extends ReadPlace {
  name: string;
  text: string;
  goal: OpenPaper["goal"];
  foot?: ReactNode;
}

/** A program with its colours and the numbers of its lines. A line is never broken: it scrolls sideways. */
export function CodeView({ name, text, goal, foot, ...reading }: CodeViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const plain = useMemo(() => text.replace(/\n$/, "").split(/\r?\n/), [text]);
  const coloured = useColours(name, text);
  const longest = useMemo(() => Math.min(LONGEST_LINE, plain.reduce((most, line) => Math.max(most, line.length), 0)), [plain]);
  const digits = String(plain.length).length;
  useMayPull(() => (box.current?.scrollTop ?? 0) <= 0);
  useReadPlace(box, reading);

  // The line that was meant stands in the upper third, where one begins to read. Once: after that the person has the word, also
  // when they come back to the file or an agent writes it anew.
  const served = useRef(reading.start?.top === undefined ? undefined : goal);
  useLayoutEffect(() => {
    const { current: element } = box;
    if (!element || !goal || served.current === goal) return;
    served.current = goal;
    const line = element.scrollHeight / Math.max(1, plain.length);
    element.scrollTop = Math.max(0, (goal.line - 1) * line - element.clientHeight / 3);
  }, [goal, plain]);

  const parts = Array.from({ length: Math.ceil(plain.length / TOGETHER) }, (_, part) => part * TOGETHER);
  const about = useSelectedIn(box);
  return (
    <>
      <div
        ref={box}
        role="region"
        aria-label={name}
        tabIndex={0}
        className="scroller-both quiet-scrollbar min-h-0 flex-1 bg-card py-3 font-mono text-small -outline-offset-2"
      >
        <div style={{ minWidth: `calc(${longest + digits}ch + 3.5rem)` }}>
          {parts.map((from) => (
            <Lines key={from} count={Math.min(TOGETHER, plain.length - from)}>
              {() =>
                plain.slice(from, from + TOGETHER).map((line, place) => (
                  <Line
                    key={place}
                    number={from + place + 1}
                    digits={digits}
                    isMeant={goal?.line === from + place + 1}
                    pieces={line.length > LONGEST_LINE ? [`${line.slice(0, LONGEST_LINE)}…`] : (coloured?.[from + place] ?? [line])}
                  />
                ))
              }
            </Lines>
          ))}
        </div>
      </div>
      <Foot about={about.lines ? about : goal ? { lines: [goal.line, goal.line] } : {}}>{foot}</Foot>
    </>
  );
}

/** Holds the place of its lines, and has them only while they are near. */
function Lines({ count, children }: { count: number; children(): ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const [isNear, setNear] = useState(false);
  useEffect(() => {
    const { current: element } = place;
    if (!element) return;
    const watcher = new IntersectionObserver(([entry]) => setNear(entry?.isIntersecting ?? false), {
      root: element.parentElement!.parentElement,
      rootMargin: "1200px 0px",
    });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);
  return (
    <div ref={place} style={{ height: `calc(${count} * var(--type-small-line))` }}>
      {isNear ? children() : null}
    </div>
  );
}

interface LineProps {
  number: number;
  digits: number;
  isMeant: boolean;
  pieces: readonly Piece[];
}

const Line = memo(function Line({ number, digits, isMeant, pieces }: LineProps) {
  return (
    <div className={cn("flex h-(--type-small-line) whitespace-pre", isMeant && "bg-found")} data-line={number}>
      <span
        aria-hidden="true"
        className={cn("sticky start-0 shrink-0 ps-4 pe-3 text-end text-muted-foreground select-none", isMeant ? "bg-found" : "bg-card")}
        style={{ width: `calc(${digits}ch + 1.75rem)` }}
      >
        {number}
      </span>
      <span className="tab-2 pe-4">
        {pieces.map((piece, place) =>
          typeof piece === "string" ? (
            piece
          ) : (
            <span key={place} className={styles[piece[0]]}>
              {piece[1]}
            </span>
          ),
        )}
      </span>
    </div>
  );
});
