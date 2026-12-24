import { describe, expect, it } from "vitest";
import type { LimitWindow } from "@/api/types";
import { areaOf, daysOf, fillings, holdsFor, lineOf, nearest, peakOf, type Point, runsOf, summaryOf } from "./history";

const HOUR = 3600;
/** A picture of one hundred hours, so that an hour is ten units wide. */
const range = { from: 0, to: 100 * HOUR };
const at = (hour: number, percent: number): Point => [hour * HOUR, percent];

const five: LimitWindow = { key: "five_hour", label: "5 часов", used: 0 };
const week: LimitWindow = { key: "seven_day", label: "Неделя", used: 0 };

describe("the line of a window", () => {
  it("rises from point to point and falls straight down at a reset", () => {
    expect(lineOf([at(0, 0), at(1, 40), at(2, 100), at(3, 0)], range)).toBe("M0 100L10 60L20 0H30V100");
  });

  it("closes its area at the bottom", () => {
    expect(areaOf([at(1, 50), at(2, 60)], range)).toBe("M10 50L20 40L20 100H10Z");
  });

  it("is broken where the Mac was asleep: by the morning a window of hours is empty, and a week is not", () => {
    const night = [at(0, 10), at(1, 20), at(9, 5), at(10, 6)];
    expect(runsOf(night, holdsFor(five))).toEqual([
      [at(0, 10), at(1, 20)],
      [at(9, 5), at(10, 6)],
    ]);
    expect(runsOf(night, holdsFor(week))).toHaveLength(1);
    expect(runsOf([at(0, 10), at(72, 12)], holdsFor(week))).toHaveLength(2);
  });

  it("knows the length of a window by its name, in either language", () => {
    const holds = (label: string) => holdsFor({ ...five, label }) / HOUR;
    expect(["5 часов", "3 ч", "5 hours", "3 h"].map(holds)).toEqual([3, 3, 3, 3]);
    expect(["Неделя", "Неделя, Opus", "30 дн", "Week", "Week, Sonnet", "30 d", "Limit"].map(holds)).toEqual(Array(7).fill(36));
  });

  it("does not leave the picture when a program tells more than all of it", () => {
    expect(lineOf([at(0, 104)], range)).toBe("M0 0");
  });
});

describe("what was the fullest", () => {
  it("is the last moment of equal ones", () => {
    expect(peakOf([at(0, 93), at(4, 20), at(8, 93), at(9, 3)])).toEqual(at(8, 93));
    expect(peakOf([])).toBeUndefined();
  });

  it("counts a window once, however long it stays full, and again after its reset", () => {
    expect(fillings([at(0, 80), at(1, 91), at(2, 95), at(3, 94), at(4, 99), at(5, 0), at(6, 92)])).toBe(2);
    expect(fillings([at(0, 80), at(1, 20)])).toBe(0);
  });

  it("is told with the window that was filled most often", () => {
    const often = { accountId: "a", key: "five_hour", points: [at(0, 93), at(1, 0), at(2, 91), at(3, 0)] };
    const once = { accountId: "a", key: "seven_day", points: [at(0, 60), at(3, 97)] };
    expect(summaryOf([often, once], [five, week])).toEqual({ peak: 97, tightest: five });
  });

  it("names no window when there is one only, or when none was filled", () => {
    const calm = { accountId: "a", key: "five_hour", points: [at(0, 41.6)] };
    expect(summaryOf([calm], [five])).toEqual({ peak: 42, tightest: undefined });
    expect(summaryOf([calm, { ...calm, key: "seven_day" }], [five, week])?.tightest).toBeUndefined();
    expect(summaryOf([], [five])).toBeUndefined();
  });
});

describe("under the pointer", () => {
  it("is the nearest point there is", () => {
    const points = [at(0, 1), at(4, 2), at(10, 3)];
    expect(nearest(points, 6 * HOUR)).toEqual(at(4, 2));
    expect(nearest(points, 99 * HOUR)).toEqual(at(10, 3));
    expect(nearest([], 0)).toBeUndefined();
  });
});

describe("the days below", () => {
  it("begin at midnight, and the first and the last are as long as they are seen", () => {
    const from = new Date(2026, 11, 17, 18).getTime() / 1000;
    const to = new Date(2026, 11, 19, 6).getTime() / 1000;
    const days = daysOf({ from, to }, 1);
    expect(days.map(({ span }) => span / HOUR)).toEqual([6, 24, 6]);
    expect(new Date(days[1]!.at * 1000).getHours()).toBe(0);
  });
});
