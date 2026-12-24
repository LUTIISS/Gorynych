import { describe, expect, it } from "vitest";
import type { Chat, Member } from "@/api/types";
import { statusOf, strongest } from "./status";

const member = (state: Member["state"]): Member => ({
  id: state,
  chatId: "c",
  accountId: "claude/own",
  provider: "claude",
  accountName: "own",
  mode: "auto",
  state,
  queued: 0,
});

const chat = (more: Partial<Chat>, ...states: Member["state"][]): Chat => ({
  id: "c",
  rev: 1,
  projectId: "p",
  title: "Чат",
  createdAt: "2026-12-24T10:00:00Z",
  updatedAt: "2026-12-24T10:00:00Z",
  archived: false,
  unread: false,
  members: states.map(member),
  ...more,
});

describe("the mark at the left of a chat", () => {
  it("says that somebody waits, whatever the others do", () => {
    expect(statusOf(chat({ unread: true }, "working", "waiting"))).toBe("waits");
  });

  it("says that somebody works, and only then what was before", () => {
    expect(statusOf(chat({ unread: true, outcome: "failed" }, "starting", "idle"))).toBe("works");
  });

  it("tells a failure from an answer until the person has looked", () => {
    expect(statusOf(chat({ unread: true, outcome: "failed" }, "idle"))).toBe("failed");
    expect(statusOf(chat({ unread: true, outcome: "done" }, "idle"))).toBe("unread");
    expect(statusOf(chat({ unread: false, outcome: "failed" }, "idle"))).toBe("quiet");
  });

  it("has nothing to say about a chat that is being read, and about one in the trash", () => {
    expect(statusOf(chat({ unread: true }, "idle"), "c")).toBe("quiet");
    expect(statusOf(chat({ unread: true }, "idle"), "another")).toBe("unread");
    expect(statusOf(chat({ unread: true, deletedAt: "2026-12-24T10:00:00Z" }, "waiting"))).toBe("quiet");
  });

  it("stands for a whole project with the strongest one", () => {
    expect(strongest(["quiet", "works", "unread", "failed"])).toBe("failed");
    expect(strongest(["works", "waits"])).toBe("waits");
    expect(strongest(["quiet", "works"])).toBe("works");
    expect(strongest([])).toBe("quiet");
  });
});
