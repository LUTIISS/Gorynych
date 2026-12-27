import type { GithubDay } from "@/api/types";

/** How strong the colour of a day is: none, and four steps up to the best days. */
export type Strength = 0 | 1 | 2 | 3 | 4;

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** As GitHub does it: the days with something in them are laid in four equal heaps, so one mad day does not make all others pale. */
export function strengthOf(days: readonly GithubDay[]): (many: number) => Strength {
  const some = days.map(({ many }) => many).filter(Boolean).toSorted((a, b) => a - b);
  const [low, middle, high] = [0.25, 0.5, 0.75].map((share) => some[Math.min(some.length - 1, Math.floor(some.length * share))] ?? 1) as [number, number, number];
  return (many) => (many === 0 ? 0 : many < low ? 1 : many < middle ? 2 : many < high ? 3 : 4);
}

/**
 * The last `weeks` of them as columns, each from the first day of a week. What is missing at both ends is empty. `first`: 1 where a week begins on Monday, 0
 * for Sunday.
 */
export function columnsOf(days: readonly GithubDay[], weeks: number, first: 0 | 1): (GithubDay | undefined)[][] {
  const last = days.at(-1);
  if (!last) return [];
  const known = new Map(days.map((day) => [day.day, day]));
  const inWeek = (new Date(at(last.day)).getUTCDay() + 7 - first) % 7;
  const begin = at(last.day) - inWeek * DAY - (weeks - 1) * 7 * DAY;
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, place) => known.get(new Date(begin + (week * 7 + place) * DAY).toISOString().slice(0, 10))),
  );
}

/** How many days in a row there is something, up to today. A day that has only begun breaks nothing. */
export function inARow(days: readonly GithubDay[]): number {
  const all = days.at(-1)?.many === 0 ? days.slice(0, -1) : days;
  const broken = all.findLastIndex(({ many }) => many === 0);
  return all.length - 1 - broken;
}

/** In which columns a month begins, for the words over them. Two that would lie on each other: the later one stays. */
export function monthsOf(columns: readonly (GithubDay | undefined)[][]): { column: number; day: string }[] {
  const NEAR = 3;
  const begins = columns.flatMap((week, column) => {
    const day = week.find((one) => one && one.day.endsWith("-01"));
    return day ? [{ column, day: day.day }] : [];
  });
  return begins.filter(({ column }, place) => (begins[place + 1]?.column ?? Number.POSITIVE_INFINITY) - column >= NEAR && column <= columns.length - 2);
}
