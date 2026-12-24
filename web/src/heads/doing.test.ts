import { describe, expect, it } from "vitest";
import type { Member } from "@/api/types";
import { doingOf, postureOf, shownOf } from "./doing";
import { heard } from "./talking";
import { postures } from "./postures";

const member = (id: string, more: Partial<Member> = {}) => ({ id, provider: "claude", state: "working", queued: 0, ...more }) as Member;
const live = (memberId: string, text: string, tool?: { id: string; name: string; title: string }) => ({ chatId: "c", memberId, block: 0, text, tool });

describe("what a head does", () => {
  it("holds what it asks in its teeth, whatever it has written before", () => {
    expect(doingOf(member("a", { state: "waiting" }), live("a", "So far"), false)).toBe("waits");
  });
  it("bows while it writes and while it works, looks up while it thinks, and narrows its eye while it checks", () => {
    const at = (one: ReturnType<typeof live> | undefined, isChecker = false) => postureOf[doingOf(member("a"), one, isChecker)];
    expect(at(live("a", "Found it"))).toBe("bowed");
    expect(at(live("a", "", { id: "t", name: "Команда", title: "pnpm test" }))).toBe("bowed");
    expect(at(undefined)).toBe("up");
    expect(at(undefined, true)).toBe("narrow");
  });
  it("has another outline in every posture", () => {
    const ways = Object.values(postures).map(({ way }) => way);
    expect(new Set(ways).size).toBe(ways.length);
  });
});

describe("whose heads are shown", () => {
  it("shows one of each program before it shows a second one of any", () => {
    const all = [member("a"), member("b"), member("c", { provider: "codex" }), member("d", { provider: "antigravity" })];
    expect(shownOf(all).map(({ id }) => id)).toEqual(["a", "c", "d"]);
    expect(shownOf(all.slice(0, 3)).map(({ id }) => id)).toEqual(["a", "c", "b"]);
  });
});

describe("who speaks right now", () => {
  it("hears words, and neither a command nor an answer that stands still", () => {
    const before = { a: live("a", "One"), b: live("b", "Two") };
    expect(heard(before, { ...before, a: live("a", "One more") })).toEqual(["a"]);
    expect(heard(before, { ...before, c: live("c", "") })).toEqual([]);
    expect(heard({}, { d: live("d", "First words") })).toEqual(["d"]);
  });
});
