import type { LimitWindow, Spent } from "@/api/types";

/** Seconds since 1970 and percent, as the core gives them. */
export type Point = Spent["points"][number];

/** What the picture shows, in seconds. */
export interface Range {
  from: number;
  to: number;
}

/** The size of the picture in units of its own. It is stretched to whatever room there is. */
export const WIDTH = 1000;
export const HEIGHT = 100;

const HOUR = 3600;

/**
 * For how long the last value may be believed. While the Mac sleeps nothing is noted, and a window of a few hours has long
 * been emptied by the morning. What was spent of a week stays spent over a night. The core names a window by its length:
 * "5 часов", "3 ч", "Week", "3 h".
 */
export const holdsFor = ({ label }: LimitWindow): number => (/час|hour|\d [чh]$/.test(label) ? 3 * HOUR : 36 * HOUR);

/** Runs of points without a hole between them. */
export function runsOf(points: Point[], holds: number): Point[][] {
  const runs: Point[][] = [];
  for (const point of points) {
    const last = runs.at(-1);
    if (last && point[0] - last.at(-1)![0] <= holds) last.push(point);
    else runs.push([point]);
  }
  return runs;
}

const round = (value: number) => Math.round(value * 10) / 10;
export const xOf = (at: number, { from, to }: Range) => ((at - from) / (to - from)) * WIDTH;
const yOf = (percent: number) => HEIGHT - Math.min(100, Math.max(0, percent));

/**
 * The line of one run. It rises from point to point and falls straight down: a window empties in one moment, and a slope
 * would tell of a time in which it had been given back little by little.
 */
export function lineOf(run: Point[], range: Range): string {
  return run
    .map(([at, percent], place) => {
      const [x, y] = [round(xOf(at, range)), round(yOf(percent))];
      if (place === 0) return `M${x} ${y}`;
      return percent < run[place - 1]![1] ? `H${x}V${y}` : `L${x} ${y}`;
    })
    .join("");
}

/** The same with everything below it. */
export function areaOf(run: Point[], range: Range): string {
  const [first, last] = [run[0]!, run.at(-1)!];
  return `${lineOf(run, range)}L${round(xOf(last[0], range))} ${HEIGHT}H${round(xOf(first[0], range))}Z`;
}

/** The fullest moment, and of equal ones the last. */
export function peakOf(points: Point[]): Point | undefined {
  return points.reduce<Point | undefined>((most, point) => (most && most[1] > point[1] ? most : point), undefined);
}

/** From here on a window is as good as empty. */
const FULL = 90;

/** How many times the window was filled so far. Each is over with its reset. */
export function fillings(points: Point[]): number {
  let count = 0;
  let isFull = false;
  for (const [place, [, percent]] of points.entries()) {
    const hasFallen = place > 0 && percent < points[place - 1]![1] - 5;
    if (hasFallen) isFull = false;
    if (percent < FULL || isFull) continue;
    isFull = true;
    count += 1;
  }
  return count;
}

export interface Summary {
  peak: number;
  /** The window that was filled most often, when there are several and one of them was. */
  tightest?: LimitWindow;
}

/** What the pictures of one subscription say in a sentence. */
export function summaryOf(series: Spent[], windows: LimitWindow[]): Summary | undefined {
  const known = windows.flatMap((window) => {
    const points = series.find(({ key }) => key === window.key)?.points ?? [];
    const peak = peakOf(points);
    return peak ? [{ window, peak: peak[1], times: fillings(points) }] : [];
  });
  if (known.length === 0) return undefined;
  const peak = Math.round(Math.max(...known.map((one) => one.peak)));
  const often = known.toSorted((a, b) => b.times - a.times)[0]!;
  return { peak, tightest: known.length > 1 && often.times > 0 ? often.window : undefined };
}

/** The point nearest to a moment: nobody aims at a line of two pixels. */
export function nearest(points: Point[], at: number): Point | undefined {
  return points.reduce<Point | undefined>(
    (best, point) => (best && Math.abs(best[0] - at) <= Math.abs(point[0] - at) ? best : point),
    undefined,
  );
}

export interface Mark {
  /** The beginning of the day. */
  at: number;
  /** How much of the picture it takes, for a name in the middle of it. */
  span: number;
}

/** The days on the picture, in the time of this device. `every` leaves out those between. */
export function daysOf({ from, to }: Range, every: number): Mark[] {
  const marks: Mark[] = [];
  const day = new Date(from * 1000);
  day.setHours(0, 0, 0, 0);
  while (day.getTime() / 1000 < to) {
    const at = day.getTime() / 1000;
    day.setDate(day.getDate() + every);
    const end = Math.min(to, day.getTime() / 1000);
    if (end > from) marks.push({ at: Math.max(from, at), span: end - Math.max(from, at) });
  }
  return marks;
}
