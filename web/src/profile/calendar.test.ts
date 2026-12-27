import { describe, expect, it } from "vitest";
import type { GithubDay } from "@/api/types";
import { columnsOf, inARow, monthsOf, strengthOf } from "./calendar";

/** So many days up to the 27th of December 2026, which was a Sunday. */
const upTo = (many: number[]): GithubDay[] =>
  many.map((one, place) => ({ day: new Date(Date.UTC(2026, 11, 27 - (many.length - 1 - place))).toISOString().slice(0, 10), many: one }));

describe("what was done on GitHub, by days", () => {
  it("makes one mad day no reason for all others to be pale", () => {
    const strength = strengthOf(upTo([0, 1, 2, 3, 4, 5, 6, 7, 400]));
    expect([0, 1, 3, 5, 7, 400].map(strength)).toEqual([0, 1, 2, 3, 4, 4]);
    expect(strengthOf([])(3)).toBe(4);
  });

  it("begins a week where the person does, and leaves empty what has not come yet", () => {
    const days = upTo(Array.from({ length: 30 }, (_, place) => place));
    const byMonday = columnsOf(days, 2, 1);
    expect(byMonday.map((week) => week[0]?.day)).toEqual(["2026-12-14", "2026-12-21"]);
    expect(byMonday[1]!.at(-1)?.day).toBe("2026-12-27");
    const bySunday = columnsOf(days, 2, 0);
    expect(bySunday[1]!.map((day) => day?.day)).toEqual(["2026-12-27", ...Array(6).fill(undefined)]);
    expect(columnsOf(days, 9, 1)[0]!.every((day) => day === undefined), "before the first day there is nothing").toBe(true);
    expect(columnsOf([], 9, 1)).toEqual([]);
  });

  it("counts the days in a row, and a day that has only begun breaks nothing", () => {
    expect([[3, 0, 1, 2], [3, 0, 1, 2, 0], [0, 0], [1, 1], []].map((many) => inARow(upTo(many)))).toEqual([2, 2, 0, 2, 0]);
  });

  it("names a month over the column in which it begins, and never two on each other", () => {
    const columns = columnsOf(upTo(Array(120).fill(1)), 15, 1);
    expect(monthsOf(columns).map(({ day }) => day)).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
  });
});
