import { expect, it } from "vitest";
import type { Chat, Containers, Servers } from "@/api/types";
import { groupsOf, holdsOf } from "./holds";

const MB = 1024 * 1024;
const chat = {
  id: "c1",
  members: [
    { id: "m1", provider: "claude", accountId: "claude/own", accountName: "Основная" },
    { id: "m2", provider: "codex", accountId: "codex/own", accountName: "Основная" },
  ],
} as unknown as Chat;
const server = { command: "", folder: "", since: "", isKnown: false, hasLog: false };
const servers: Servers = {
  runs: [
    { ...server, id: "1", name: "vite", memory: 90 * MB, chatId: "c1" },
    { ...server, id: "2", name: "next dev", memory: 700 * MB, chatId: "c2" },
    { ...server, id: "3", name: "http.server", memory: 10 * MB },
  ],
  rests: [],
  agents: [
    { chatId: "c1", memberId: "m1", memory: 400 * MB },
    { chatId: "c1", memberId: "m2", memory: 500 * MB },
    { chatId: "c2", memberId: "m9", memory: 100 * MB },
  ],
};
const one = { image: "postgres:16", runs: true, isIll: false };
const containers: Containers = {
  docker: "on",
  hasCompose: true,
  all: [
    { ...one, id: "x", name: "tool", memory: 5 * MB },
    { ...one, id: "a", name: "db", group: "shop", memory: 200 * MB },
    { ...one, id: "b", name: "cache", group: "shop", runs: false },
  ],
};

it("counts for a chat its agents and their servers, and for the project everything", () => {
  const holds = holdsOf(servers, containers, chat);
  expect(holds.chat.map(({ name, kind }) => [name, kind])).toEqual([
    ["Codex", "codex"],
    ["Claude", "claude"],
    ["vite", "server"],
  ]);
  expect(holds.ofChat).toBe(990 * MB);
  expect([holds.ofProject, holds.ofContainers]).toEqual([2005 * MB, 205 * MB]);
});

it("holds nothing while nobody works, and does not wait for Docker", () => {
  expect(holdsOf({ runs: [], rests: [], agents: [] }, undefined, chat)).toEqual({ chat: [], ofChat: 0, ofProject: 0, ofContainers: 0 });
});

it("keeps the containers of one file together", () => {
  expect(groupsOf(containers).map(({ name, all }) => [name, all.map(({ id }) => id)])).toEqual([
    ["shop", ["a", "b"]],
    [undefined, ["x"]],
  ]);
});
