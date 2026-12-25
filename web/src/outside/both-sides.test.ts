import { expect, it } from "vitest";
import type { Miss, Pause } from "@/api/types";
import { bothSides } from "./both-sides";

const NOW = Date.parse("2026-12-25T13:00:00Z");
/** Minutes before now. */
const at = (ago: number) => new Date(NOW - ago * 60_000).toISOString();
const miss = (from: number, to: number): Miss => ({ from: at(from), to: at(to), why: "refused", how: "refused", name: "iPhone" });
const pause = (from: number, to: number, why: Pause["why"]): Pause => ({ from: at(from), to: at(to), why, load: 0 });

it("says that it was the phone when the Mac has looked and noticed nothing", () => {
  const [one] = bothSides({ since: at(9000), pauses: [pause(300, 290, "line")], misses: [miss(177, 160)] }, NOW);
  expect(one).toMatchObject({ here: undefined, isClear: true });
});

it("says what was wrong on the Mac at the same time, and of two reasons the one that took longer", () => {
  const pauses = [pause(180, 176, "service"), pause(175, 100, "asleep"), pause(90, 80, "line")];
  const [one] = bothSides({ since: at(9000), pauses, misses: [miss(177, 160)] }, NOW);
  expect(one).toMatchObject({ here: "asleep", isClear: false });
});

it("does not need both clocks to agree to the second", () => {
  for (const near of [pause(178, 177.2, "line"), pause(175.8, 175, "line")]) {
    const [one] = bothSides({ since: at(9000), pauses: [near], misses: [miss(177, 176)] }, NOW);
    expect(one!.here).toBe("line");
  }
});

it("claims nothing about a time when the Mac has not looked yet", () => {
  for (const since of [undefined, at(170)]) {
    const [one] = bothSides({ since, pauses: [], misses: [miss(177, 160)] }, NOW);
    expect(one).toMatchObject({ here: undefined, isClear: false });
  }
});

it("has the newest first, and nothing from the day before", () => {
  const all = bothSides({ since: at(9000), pauses: [], misses: [miss(2000, 1990), miss(300, 299), miss(20, 10)] }, NOW);
  expect(all.map(({ miss }) => miss.from)).toEqual([at(20), at(300)]);
});
