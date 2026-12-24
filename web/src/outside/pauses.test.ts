import { describe, expect, it } from "vitest";
import type { Pause } from "@/api/types";
import { lastDay, report } from "./pauses";

const NOW = Date.parse("2026-12-24T20:00:00Z");
const HOUR = 3_600_000;
const at = (ago: number) => new Date(NOW - ago).toISOString();
const pause = (hoursAgo: number, seconds: number, why: Pause["why"], load = 0): Pause => ({
  from: at(hoursAgo * HOUR),
  to: at(hoursAgo * HOUR - seconds * 1000),
  why,
  load,
});

describe("the last day", () => {
  it("has nothing to tell before anybody has looked", () => {
    expect(lastDay({ pauses: [] }, NOW)).toBeUndefined();
  });

  it("begins later when the Mac has only just begun to look, and says so", () => {
    expect(lastDay({ since: at(3 * HOUR), pauses: [] }, NOW)).toEqual({
      since: NOW - 3 * HOUR,
      isWhole: false,
      pauses: [],
      count: 0,
      longest: 0,
      why: undefined,
    });
    expect(lastDay({ since: at(90 * HOUR), pauses: [] }, NOW)).toMatchObject({ since: NOW - 24 * HOUR, isWhole: true });
  });

  it("has the newest first, and nothing from the day before", () => {
    const pauses = [pause(30, 60, "way"), pause(8, 71, "memory"), pause(2, 12, "line")];
    const told = lastDay({ since: at(90 * HOUR), pauses }, NOW)!;
    expect(told.pauses.map(({ why }) => why)).toEqual(["line", "memory"]);
    expect(told.longest).toBe(71_000);
  });

  it("names what was behind most of them", () => {
    const pauses = (["line", "memory", "memory"] as const).map((why, place) => pause(20 - place, 20, why));
    expect(lastDay({ since: at(90 * HOUR), pauses }, NOW)).toMatchObject({ count: 3, why: "memory" });
  });

  it("speaks of a night of sleep and of an update only when there was nothing else, and always has them in the list", () => {
    const [night, update] = [pause(12, 7 * 3600, "asleep"), pause(3, 18, "closed")];
    const told = lastDay({ since: at(90 * HOUR), pauses: [night, update, pause(2, 12, "way")] }, NOW)!;
    expect(told).toMatchObject({ count: 1, longest: 12_000, why: "way" });
    expect(told.pauses).toHaveLength(3);
    expect(lastDay({ since: at(90 * HOUR), pauses: [night] }, NOW)).toMatchObject({ count: 1, longest: 7 * HOUR, why: "asleep" });
  });
});

describe("the report", () => {
  it("has times, lengths and reasons, and nothing that says whose Mac it is", () => {
    const kept = { since: at(5 * HOUR), pauses: [pause(2, 71, "memory", 132), pause(1, 12, "line")] };
    expect(report(kept, "0.8.0", NOW)).toBe(
      [
        "Gorynych 0.8.0, access from anywhere",
        "watched since 2026-12-24T15:00:00Z, asked at 2026-12-24T20:00:00Z",
        "2026-12-24T18:00:00Z  71 s  memory  load 132",
        "2026-12-24T19:00:00Z  12 s  line  load 0",
      ].join("\n"),
    );
    expect(report({ since: at(HOUR), pauses: [] }, "0.8.0", NOW)).toContain("no interruption");
  });
});
