import { expect, it } from "vitest";
import type { Chat, MemberState } from "@/api/types";
import { wanting } from "./count";

const chat = (id: string, more: Partial<Chat> = {}, state: MemberState = "idle"): Chat => ({
  id,
  rev: 1,
  projectId: "p",
  title: id,
  createdAt: "2026-12-24T08:00:00Z",
  updatedAt: "2026-12-24T08:00:00Z",
  archived: false,
  unread: false,
  members: [
    { id: "m", chatId: id, accountId: "claude/own", provider: "claude", accountName: "own", mode: "auto", state, queued: 0 },
  ],
  ...more,
});

const chats = [
  chat("quiet"),
  chat("works", {}, "working"),
  chat("news", { unread: true }),
  chat("waits", {}, "waiting"),
  chat("put away", { unread: true, archived: true }),
  chat("thrown out", { unread: true, deletedAt: "2026-12-24T08:00:00Z" }, "waiting"),
];
const names = (reading: string | null) => wanting(chats, reading).map(({ id }) => id);

it("the number on the icon counts what the Mac counts: something new, or somebody who waits", () => {
  expect(names(null)).toEqual(["news", "waits"]);
});

it("a chat in front of the person has nothing new, but whoever waits there still waits", () => {
  expect(names("news")).toEqual(["waits"]);
  expect(names("waits")).toEqual(["news", "waits"]);
});
