import { beforeEach, describe, expect, it } from "vitest";
import type { Chat, Member } from "@/api/types";
import { data } from "./data";
import { away } from "./away";
import { emptyData } from "./reduce";
import { unfolded } from "./sidebar";
import { neighbour, nextNeeding } from "./walk";

const chat = (id: string, projectId: string, minute: number, state: Member["state"] = "idle", more: Partial<Chat> = {}): Chat => ({
  id,
  rev: 1,
  projectId,
  title: id,
  createdAt: "2026-12-24T10:00:00Z",
  updatedAt: `2026-12-24T10:${String(minute).padStart(2, "0")}:00Z`,
  archived: false,
  unread: false,
  members: [
    { id: `${id}-m`, chatId: id, accountId: "claude/own", provider: "claude", accountName: "own", mode: "auto", state, queued: 0 },
  ],
  ...more,
});

function show(chats: Chat[], settings: Record<string, unknown> = {}) {
  const projects = ["app", "site"].map((id) => ({ id, name: id, path: `/p/${id}` }));
  data.set({ ...emptyData, ready: true, projects, chats, settings });
}

beforeEach(() => {
  unfolded.set(new Set());
  away.set(undefined);
});

describe("going through the chats with the keys", () => {
  it("goes in the order of the sidebar and round", () => {
    show([chat("a", "app", 9), chat("b", "app", 8), chat("c", "site", 5), chat("w", "site", 1, "waiting")]);
    const walk = (from: string | undefined, by: 1 | -1) => neighbour(from, by)?.id;
    expect(["w", "a", "b", "c"].map((id) => walk(id, 1))).toEqual(["a", "b", "c", "w"]);
    expect(walk("w", -1)).toBe("c");
    // From another page, or from a chat that is not in the list.
    expect([walk(undefined, 1), walk("gone", -1)]).toEqual(["w", "c"]);
  });

  it("goes through what has ended while the person was away where it stands: over the projects", () => {
    show([chat("a", "app", 9), chat("n", "site", 5, "idle", { unread: true }), chat("w", "site", 1, "waiting")]);
    expect(["w", "a"].map((id) => neighbour(id, 1)?.id)).toEqual(["a", "n"]);
    away.set({ since: "2026-12-24T01:00:00Z", until: "2026-12-24T10:30:00Z" });
    expect(["w", "n", "a"].map((id) => neighbour(id, 1)?.id)).toEqual(["n", "a", "w"]);
    expect(nextNeeding("w")?.id).toBe("n");
  });

  it("goes through what is pinned and what goes by the clock where they stand, unless they are folded away", () => {
    const daily = { id: "r", chatId: "t", text: "Прогони тесты", to: ["t-m"], rule: { kind: "every", minutes: 60 }, on: true } as const;
    const chats = [chat("a", "app", 9), chat("t", "app", 8, "idle", { unread: true }), chat("p", "site", 5)];
    const walk = () => ["a", "p", "t"].map((id) => neighbour(id, 1)?.id);
    const settle = (settings: Record<string, unknown>) => {
      show(chats, { pinnedChats: ["p"], ...settings });
      data.set({ ...data.get(), repeats: [{ ...daily, to: [...daily.to], next: "2026-12-24T11:00:00Z" }] });
    };
    settle({});
    expect(walk()).toEqual(["p", "t", "a"]);
    settle({ folded: [":clock"] });
    expect(walk()).toEqual(["p", "a", "p"]);
    expect(nextNeeding("a")?.id, "wherever it is folded away").toBe("t");
    settle({ clockApart: false });
    expect(walk()).toEqual(["t", "a", "p"]);
  });

  it("passes by what is folded away or not shown", () => {
    const many = Array.from({ length: 9 }, (_, place) => chat(`a${place}`, "app", 50 - place));
    show([...many, chat("c", "site", 5)]);
    expect(neighbour("a4", 1)?.id).toBe("c");
    unfolded.set(new Set(["app"]));
    expect(neighbour("a4", 1)?.id).toBe("a5");
    show([...many, chat("c", "site", 5)], { folded: ["app"] });
    expect(neighbour("c", 1)).toBeUndefined();
  });
});

describe("the next chat that needs me", () => {
  it("is one that waits, and only then one with news", () => {
    show([
      chat("n", "app", 9, "idle", { unread: true }),
      chat("w1", "app", 8, "waiting"),
      chat("w2", "site", 7, "waiting"),
      chat("quiet", "site", 6),
    ]);
    expect(nextNeeding("quiet")?.id).toBe("w1");
    expect(nextNeeding("w1")?.id).toBe("w2");
    expect(nextNeeding("w2")?.id).toBe("w1");
  });

  it("finds news also in a folded project, and nobody when there is nothing", () => {
    const news = chat("n", "app", 9, "idle", { unread: true, outcome: "failed" });
    show([news, chat("quiet", "site", 6)], { folded: ["app"] });
    expect(nextNeeding("quiet")?.id).toBe("n");
    expect(nextNeeding("n")).toBeUndefined();
  });
});
