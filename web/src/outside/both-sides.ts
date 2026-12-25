import type { Miss, Pause, Pauses } from "@/api/types";

/** A time in which a phone did not get through, and what the Mac knows about the same time. */
export interface Case {
  miss: Miss;
  /** What was wrong on the side of the Mac. */
  here?: Pause["why"];
  /** The Mac was there and has looked, and has noticed nothing. So most likely it was on the side of the phone. */
  isClear: boolean;
}

const DAY = 24 * 60 * 60_000;
/** The Mac asks its address once a minute, and both have clocks of their own. */
const LEEWAY = 20_000;

const span = ({ from, to }: { from: string; to: string }) => [Date.parse(from), Date.parse(to)] as const;

/** Lays both sides next to each other: the last day, the newest first. */
export function bothSides({ since, pauses, misses }: Pauses, now: number): Case[] {
  const cases = misses
    .filter(({ to }) => Date.parse(to) > now - DAY)
    .map((miss) => {
      const [from, to] = span(miss);
      const shared = pauses.map((pause) => {
        const [begin, end] = span(pause);
        return { why: pause.why, long: Math.min(end, to + LEEWAY) - Math.max(begin, from - LEEWAY) };
      });
      const here = shared.filter(({ long }) => long > 0).toSorted((one, other) => other.long - one.long)[0]?.why;
      return { miss, here, isClear: !here && since !== undefined && Date.parse(since) <= from };
    });
  return cases.toReversed();
}
