import { describe, expect, it } from "vitest";
import type { Bringing, Offer } from "@/api/types";
import { countOf, hasChanged } from "./bringing";

const offer: Offer = {
  total: 312,
  month: 45,
  here: 3,
  since: "2026-10-03T10:00:00Z",
  places: [
    { folder: "/p/site", projectId: "site", total: 120 },
    { folder: "/p/old", total: 7 },
  ],
};

const at = (stage: Bringing["stage"], moment = "2026-12-24T10:00:00Z"): Bringing => ({
  id: "b",
  stage,
  wish: {},
  total: 312,
  added: 120,
  archived: 100,
  failed: 0,
  at: moment,
  seen: false,
});

describe("everything from the terminal", () => {
  it("is counted before it comes", () => {
    expect(countOf(offer, {})).toBe(312);
    expect(countOf(offer, { month: true })).toBe(45);
    expect(countOf(offer, { folder: "/p/old" })).toBe(7);
    // Somebody has added them from another device meanwhile.
    expect(countOf(offer, { folder: "/p/gone" })).toBe(0);
  });

  it("makes the list ask again once it has ended, and not with every step", () => {
    const later = "2026-12-24T10:01:00Z";
    expect(hasChanged(undefined, at("looking"))).toBe(false);
    expect(hasChanged(at("looking"), at("working"))).toBe(false);
    expect(hasChanged(at("working"), at("done", later))).toBe(true);
    expect(hasChanged(at("working"), at("stopped", later))).toBe(true);
    expect(hasChanged(undefined, at("done")), "it was over between two looks").toBe(true);
    expect(hasChanged(at("done"), at("done", later)), "and so was the next one").toBe(true);
    expect(hasChanged(at("done"), { ...at("done"), seen: true })).toBe(false);
    expect(hasChanged(at("done"), undefined), "it was taken back").toBe(true);
  });
});
