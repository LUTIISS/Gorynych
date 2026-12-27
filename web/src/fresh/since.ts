import type { Version } from "./versions";

const numbers = (version: string) => version.split(".").map(Number);

/** Whether the first one is the newer. */
export function isNewer(one: string, other: string): boolean {
  const [a, b] = [numbers(one), numbers(other)];
  const place = a.findIndex((number, at) => number !== (b[at] ?? 0));
  return place !== -1 && a[place]! > (b[place] ?? 0);
}

/**
 * What somebody has not seen yet who had the version `seen` and has `now`. Whoever jumps over a few gets all of them, and whoever comes from before this
 * was kept only the last one: nobody knows how long ago that was.
 */
export const since = (all: readonly Version[], seen: string | undefined, now: string): Version[] =>
  all.filter(({ version }) => !isNewer(version, now) && (seen ? isNewer(version, seen) : version === now));
