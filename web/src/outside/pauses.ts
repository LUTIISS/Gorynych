import type { Pause, Pauses } from "@/api/types";

/** What the Mac has noticed by itself. */
type OwnSide = Omit<Pauses, "misses">;

const DAY = 24 * 60 * 60_000;

export interface LastDay {
  /** A day ago, or later when nobody has looked before. */
  since: number;
  isWhole: boolean;
  /** All of them, the newest first. */
  pauses: Pause[];
  /** What is worth a sentence. The rests count only when there was nothing else. */
  count: number;
  /** The longest of those, in milliseconds. */
  longest: number;
  /** What was behind most of those. */
  why?: Pause["why"];
}

/** Nothing is wrong then: the Mac sleeps, or somebody has closed the app. */
const RESTS: readonly Pause["why"][] = ["asleep", "closed"];

const lengthOf = ({ from, to }: Pause) => Date.parse(to) - Date.parse(from);

/** Nothing when nobody has looked yet. */
export function lastDay({ since: begun, pauses }: OwnSide, now: number): LastDay | undefined {
  if (begun === undefined) return undefined;
  const since = Math.max(Date.parse(begun), now - DAY);
  const inside = pauses.filter(({ to }) => Date.parse(to) > since).toReversed();
  const troubles = inside.filter(({ why }) => !RESTS.includes(why));
  const told = troubles.length > 0 ? troubles : inside;
  const times = new Map<Pause["why"], number>();
  for (const { why } of told) times.set(why, (times.get(why) ?? 0) + 1);
  const [why] = [...times].toSorted(([, one], [, other]) => other - one)[0] ?? [];
  const longest = Math.max(0, ...told.map(lengthOf));
  return { since, isWhole: since === now - DAY, pauses: inside, count: told.length, longest, why };
}

/** For whoever repairs this: English, in the time of nobody, and nothing in it says whose Mac it is. */
export function report({ since, pauses }: OwnSide, version: string, now: number): string {
  const time = (at: string | number) => `${new Date(at).toISOString().slice(0, 19)}Z`;
  const lines = pauses.map((one) => `${time(one.from)}  ${lengthOf(one) / 1000} s  ${one.why}  load ${one.load}`);
  const head = [`Gorynych ${version}, access from anywhere`, `watched since ${since ? time(since) : "never"}, asked at ${time(now)}`];
  return [...head, ...(lines.length > 0 ? lines : ["no interruption"])].join("\n");
}
