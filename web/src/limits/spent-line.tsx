import { type PointerEvent, useMemo, useState } from "react";
import type { LimitWindow } from "@/api/types";
import { cn } from "@/lib/cn";
import { locale } from "@/lib/language";
import { type Level, levelOf } from "@/lib/limits";
import { clock } from "@/lib/time";
import { text } from "@/text";
import {
  areaOf,
  daysOf,
  HEIGHT,
  holdsFor,
  lineOf,
  nearest,
  peakOf,
  type Point,
  type Range,
  runsOf,
  WIDTH,
  xOf,
} from "./history";

const dots: Record<Level, string> = { normal: "bg-bar", high: "bg-warning-mark", full: "bg-danger-mark" };

interface SpentLineProps {
  window: LimitWindow;
  points: Point[];
  range: Range;
  days: number;
}

/** How full a window was over time, with its resets. One line needs no key and no axis: it goes from empty to full. */
export function SpentLine({ window, points, range, days }: SpentLineProps) {
  const [pointed, setPointed] = useState<Point>();
  const runs = useMemo(() => runsOf(points, holdsFor(window)), [points, window.label]);
  const peak = peakOf(points);
  if (!peak) return null;
  const along = (at: number) => `${(xOf(at, range) / WIDTH) * 100}%`;
  const point = (event: PointerEvent<HTMLElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const part = (event.clientX - left) / width;
    setPointed(nearest(points, range.from + part * (range.to - range.from)));
  };
  // A hundred windows side by side are read as one shape, and their edges would only make a fence of it.
  const isDense = days > 7;
  return (
    <figure className="mt-2">
      <div
        role="img"
        aria-label={text.spent.picture(window.label, days, Math.round(peak[1]))}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={() => setPointed(undefined)}
        className="relative h-12 cursor-crosshair touch-pan-y border-y"
      >
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          className="absolute inset-0 size-full overflow-visible"
        >
          {runs.map((run) => (
            <g key={run[0]![0]}>
              <path d={areaOf(run, range)} className={cn("fill-bar", isDense ? "opacity-35" : "opacity-20")} />
              <path
                d={lineOf(run, range)}
                fill="none"
                strokeWidth={isDense ? 1 : 1.5}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className="stroke-bar"
              />
            </g>
          ))}
        </svg>
        <Dot at={along(peak[0])} percent={peak[1]} />
        {pointed ? <Reading at={along(pointed[0])} point={pointed} isLate={xOf(pointed[0], range) > WIDTH / 2} /> : null}
      </div>
      <Days range={range} days={days} />
    </figure>
  );
}

function Dot({ at, percent }: { at: string; percent: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ left: at, top: `${100 - Math.min(100, percent)}%` }}
      className={cn("absolute size-2 -translate-1/2 rounded-full outline-2 outline-card", dots[levelOf(Math.round(percent))])}
    />
  );
}

/** A hair through the nearest point, and what it says. */
function Reading({ at, point: [moment, percent], isLate }: { at: string; point: Point; isLate: boolean }) {
  const date = new Date(moment * 1000);
  const day = date.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
  return (
    <>
      <span aria-hidden="true" style={{ left: at }} className="pointer-events-none absolute inset-y-0 w-px bg-ring" />
      <Dot at={at} percent={percent} />
      <span
        aria-hidden="true"
        style={{ left: at }}
        className={cn(
          "pointer-events-none absolute bottom-full z-10 mb-1 flex gap-1.5 rounded-md border bg-card px-2 py-1 text-small whitespace-nowrap tabular-nums shadow-soft",
          isLate ? "-translate-x-full" : "",
        )}
      >
        <span className="font-medium">{text.common.percent(Math.round(percent))}</span>
        <span className="text-muted-foreground">
          {day}, {clock(moment * 1000)}
        </span>
      </span>
    </>
  );
}

/** Which day it was. For a month the first day of every week is enough. */
function Days({ range, days }: { range: Range; days: number }) {
  const isWeek = days <= 7;
  const marks = daysOf(range, isWeek ? 1 : 7);
  const whole = range.to - range.from;
  return (
    <figcaption aria-hidden="true" className="flex text-label text-muted-foreground">
      {marks.map(({ at, span }) => {
        const date = new Date(at * 1000);
        const name = date.toLocaleDateString(locale, isWeek ? { weekday: "short" } : { day: "numeric", month: "short" });
        return (
          <span
            key={at}
            style={{ width: `${(span / whole) * 100}%` }}
            className={cn("overflow-hidden whitespace-nowrap", isWeek && "text-center")}
          >
            {/* A piece of a day at the edge has no room for its name */}
            {span / whole > (isWeek ? 0.08 : 0.12) ? name : null}
          </span>
        );
      })}
    </figcaption>
  );
}
