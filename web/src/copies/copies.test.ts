import { describe, expect, it } from "vitest";
import type { Copies } from "@/api/types";
import { hasReturned } from "./copies";
import { rowTime, saidTime } from "./when";

const copies = (more: Partial<Copies> = {}): Copies => ({
  data: "/data",
  folder: "/copies",
  isUsual: true,
  list: [],
  files: 0,
  ...more,
});

describe("copies of the chats", () => {
  it("tell once that something has come back", () => {
    const returning = copies({ doing: { kind: "returning", done: 3, total: 12 } });
    const over = copies({ returned: { at: "2026-12-20T10:00:00Z", chats: 12, ended: "2026-12-24T10:00:00Z" } });
    expect(hasReturned(returning, over)).toBe(true);
    expect(hasReturned(copies(), over), "it was over before anybody has looked").toBe(true);
    expect(hasReturned(over, over)).toBe(false);
    expect(hasReturned({ ...over, doing: { kind: "copying" } }, over)).toBe(false);
    const again = copies({ returned: { at: "2026-12-20T10:00:00Z", chats: 0, ended: "2026-12-24T11:00:00Z" } });
    expect(hasReturned(over, again)).toBe(true);
    expect(hasReturned(undefined, over), "the page has only just come").toBe(false);
    expect(hasReturned(returning, copies({ problem: "Эта копия не читается" })), "nothing has come back").toBe(false);
  });

  it("say when they were made, by themselves and inside of a sentence", () => {
    const now = new Date(2026, 11, 24, 18, 0).getTime();
    const at = (day: number) => new Date(2026, 11, day, 9, 5).toISOString();
    expect([24, 23, 20].map((day) => rowTime(at(day), now))).toEqual(["Сегодня, 09:05", "Вчера, 09:05", "Воскресенье, 20 декабря, 09:05"]);
    expect([24, 23, 20].map((day) => saidTime(at(day), now))).toEqual(["сегодня, 09:05", "вчера, 09:05", "20 декабря, 09:05"]);
  });
});
