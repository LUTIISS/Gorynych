import { describe, expect, it } from "vitest";
import type { Chat, Worktree } from "@/api/types";
import { arranged, standingOf, weightOf } from "./standing";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const DAY = 24 * 60 * 60_000;
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

const copy = (more: Partial<Worktree> = {}): Worktree => ({
  path: "/p-trees/one",
  branch: "one",
  main: false,
  changed: 0,
  subject: "",
  touched: ago(10),
  ...more,
});

const chat = (more: Partial<Chat> = {}, state: Chat["members"][number]["state"] = "idle"): Chat =>
  ({ id: "c", archived: false, updatedAt: ago(10), members: [{ id: "m", state, queued: 0 }], ...more }) as unknown as Chat;

describe("where a working copy stands", () => {
  it("is in work while somebody answers there, however old it is", () => {
    expect(standingOf(copy(), [chat({}, "working")], NOW)).toBe("working");
    expect(standingOf(copy(), [chat({}, "waiting")], NOW)).toBe("working");
    expect(standingOf(copy(), [chat()], NOW)).toBe("free");
  });

  it("is in work for three days after the last thing that was done or said there", () => {
    expect(standingOf(copy({ touched: ago(2) }), [], NOW)).toBe("working");
    expect(standingOf(copy({ touched: ago(4) }), [], NOW)).toBe("free");
    expect(standingOf(copy(), [chat({ updatedAt: ago(1) })], NOW)).toBe("working");
    expect(standingOf(copy(), [chat({ updatedAt: ago(1), archived: true })], NOW)).toBe("free");
  });

  it("may go at once when the main branch has everything of it", () => {
    expect(standingOf(copy({ touched: ago(0), merged: true }), [], NOW)).toBe("free");
    expect(standingOf(copy({ touched: ago(0), merged: true, changed: 1 }), [], NOW)).toBe("working");
  });

  it("has to be saved first when something of it is nowhere else", () => {
    expect(standingOf(copy({ changed: 2 }), [], NOW)).toBe("unsaved");
    expect(standingOf(copy({ alone: 1 }), [], NOW)).toBe("unsaved");
    expect(standingOf(copy({ unknown: [".env"], merged: true }), [], NOW)).toBe("unsaved");
  });

  it("may go when its folder is gone anyway", () => {
    expect(standingOf(copy({ gone: true, changed: 0, touched: undefined }), [], NOW)).toBe("free");
  });
});

it("puts every copy into its place, the freshest first, and leaves the folder of the project out", () => {
  const all = [
    copy({ path: "/p", main: true, touched: ago(0) }),
    copy({ path: "/old", touched: ago(30), size: 5 }),
    copy({ path: "/new", touched: ago(8), size: 7 }),
    copy({ path: "/open", changed: 1 }),
    copy({ path: "/busy", touched: ago(1) }),
  ];
  const { working, unsaved, free } = arranged(all, () => [], NOW);
  const paths = (some: typeof free) => some.map((one) => one.copy.path);
  expect([paths(working), paths(unsaved), paths(free)]).toEqual([["/busy"], ["/open"], ["/new", "/old"]]);
  expect(weightOf(free.map((one) => one.copy))).toBe(12);
  // The project may lie in one of them, and that one never goes.
  expect(paths(arranged(all, () => [], NOW, "/old").working)).toEqual(["/busy", "/old"]);
});
