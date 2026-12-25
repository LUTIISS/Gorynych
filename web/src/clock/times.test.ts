import { describe, expect, it } from "vitest";
import type { Repeat } from "@/api/types";
import { repeatsIn, timesOf } from "./times";

const one = (id: string, chatId: string, next?: string, on = true): Repeat => ({
  id,
  chatId,
  text: id,
  to: [],
  rule: { kind: "every", minutes: 60 },
  on,
  next: next && `2026-12-24T${next}:00Z`,
});

const repeats = [one("late", "a", "18:00"), one("soon", "a", "09:30"), one("off", "b", "08:00", false), one("other", "c", "12:00")];

describe("when the clock speaks", () => {
  it("is known for every chat where something is switched on, and it is the soonest", () => {
    expect([...timesOf(repeats)]).toEqual([
      ["a", Date.parse("2026-12-24T09:30:00Z")],
      ["c", Date.parse("2026-12-24T12:00:00Z")],
    ]);
  });

  it("puts what is repeated in one chat in its order", () => {
    expect(repeatsIn(repeats, "a").map(({ id }) => id)).toEqual(["soon", "late"]);
    expect(repeatsIn(repeats, "b")).toEqual([]);
  });
});
