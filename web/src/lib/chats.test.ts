import { describe, expect, it } from "vitest";
import type { Account, Chat, Member, Project } from "@/api/types";
import { arrange, daysLeft, filterChats, lately, placeOf, suggest } from "./chats";

const projects: Project[] = [
  { id: "site", name: "site", path: "/p/site" },
  { id: "app", name: "app", path: "/p/app" },
];

const member = (accountId: string, more: Partial<Member> = {}): Member => ({
  id: `${accountId}-member`,
  chatId: "",
  accountId,
  provider: "claude",
  accountName: accountId,
  mode: "program",
  state: "idle",
  queued: 0,
  ...more,
});

const chat = (id: string, projectId: string, minute: number, more: Partial<Chat> = {}): Chat => ({
  id,
  rev: 1,
  projectId,
  title: id,
  createdAt: "2026-12-23T10:00:00Z",
  updatedAt: `2026-12-23T10:${String(minute).padStart(2, "0")}:00Z`,
  archived: false,
  unread: false,
  members: [member("a")],
  ...more,
});

const account = (id: string, status: Account["status"] = "ready"): Account => ({
  id,
  rev: 1,
  provider: "claude",
  name: id,
  own: false,
  status,
  limits: [],
  models: [],
});

const ids = (chats: Chat[]) => chats.map(({ id }) => id);

describe("the list of chats", () => {
  it("groups by project, the freshest project and the freshest chat first", () => {
    const { groups } = arrange([chat("1", "app", 5), chat("2", "site", 20), chat("3", "app", 30)], projects);
    expect(groups.map(({ project, chats }) => [project?.name, ids(chats)])).toEqual([
      ["app", ["3", "1"]],
      ["site", ["2"]],
    ]);
  });

  it("shows a chat that waits for the person once, at the top", () => {
    const asking = chat("1", "app", 5, { members: [member("a", { state: "waiting" })] });
    const { needsMe, groups } = arrange([asking, chat("2", "app", 6)], projects);
    expect(ids(needsMe)).toEqual(["1"]);
    expect(groups.flatMap(({ chats }) => ids(chats))).toEqual(["2"]);
  });

  it("brings back an archived chat when it asks for something", () => {
    const asking = chat("1", "app", 5, { archived: true, members: [member("a", { state: "waiting" })] });
    const { needsMe, groups } = arrange([asking, chat("2", "app", 6, { archived: true })], projects);
    expect([ids(needsMe), groups]).toEqual([["1"], []]);
  });

  it("has nothing from the trash", () => {
    const thrown = { deletedAt: "2026-12-23T10:00:00Z" };
    const asking = chat("1", "app", 5, { ...thrown, members: [member("a", { state: "waiting" })] });
    expect(arrange([asking, chat("2", "app", 6, thrown)], projects)).toEqual({ needsMe: [], groups: [] });
  });

  it("does not lose chats of a removed project", () => {
    const { groups } = arrange([chat("1", "gone", 5)], projects);
    expect(groups).toMatchObject([{ projectId: "gone", project: undefined }]);
  });
});

describe("finding chats", () => {
  const chats = [
    chat("Лимиты в панели", "site", 1, { members: [member("a"), member("b")] }),
    chat("Приём платежей", "app", 2, { members: [member("a", { state: "waiting" })] }),
    chat("Ёлка на сайте", "site", 3, { members: [member("b", { state: "starting" })] }),
  ];
  const found = (filters: Parameters<typeof filterChats>[1]) => ids(filterChats(chats, filters));

  it("goes by the title, the project, the subscription and what is going on", () => {
    expect(found({})).toHaveLength(3);
    expect(found({ words: "панели лим" })).toEqual(["Лимиты в панели"]);
    expect(found({ projectId: "site" })).toEqual(["Лимиты в панели", "Ёлка на сайте"]);
    expect(found({ accountId: "a" })).toEqual(["Лимиты в панели", "Приём платежей"]);
    expect(found({ activity: "needs" })).toEqual(["Приём платежей"]);
    expect(found({ activity: "working" })).toEqual(["Ёлка на сайте"]);
    expect(found({ activity: "free" })).toEqual(["Лимиты в панели"]);
  });

  it("takes all conditions together", () => {
    expect(found({ projectId: "site", accountId: "b", words: "елка" })).toEqual(["Ёлка на сайте"]);
    expect(found({ projectId: "app", activity: "free" })).toEqual([]);
  });
});

describe("the trash", () => {
  const now = Date.parse("2026-12-23T10:00:00Z");
  const before = (days: number) => new Date(now - days * 86_400_000).toISOString();

  it("is stronger than the archive", () => {
    expect(placeOf(chat("1", "app", 1))).toBe("chats");
    expect(placeOf(chat("1", "app", 1, { archived: true }))).toBe("archive");
    expect(placeOf(chat("1", "app", 1, { archived: true, deletedAt: before(1) }))).toBe("trash");
  });

  it("keeps a chat for thirty days", () => {
    expect(daysLeft(before(0), now)).toBe(30);
    // The page has not looked at its clock yet since the chat was thrown out.
    expect(daysLeft(before(-0.001), now)).toBe(30);
    expect(daysLeft(before(0.9), now)).toBe(30);
    expect(daysLeft(before(28.5), now)).toBe(2);
    expect(daysLeft(before(29.5), now)).toBe(0);
    expect(daysLeft(before(31), now)).toBe(0);
  });
});

describe("the list of projects", () => {
  it("begins with the lately used, and ends with those nobody has talked in, by name", () => {
    const all = ["b", "я", "a", "а"].map((id) => ({ id, name: id, path: `/p/${id}` }));
    const chats = [chat("1", "b", 1), chat("2", "a", 9), chat("3", "b", 5)];
    expect(lately(all, chats).map(({ id }) => id)).toEqual(["a", "b", "а", "я"]);
  });
});

describe("what a new chat begins with", () => {
  const chats = [
    chat("old", "app", 1, { members: [member("a", { mode: "auto", model: "big" })] }),
    chat("new", "site", 9, { members: [member("a", { mode: "plan" }), member("b")] }),
  ];
  const accounts = [account("a"), account("b"), account("c")];

  it("repeats the last chat", () => {
    expect(suggest(chats, projects, accounts)).toEqual({
      projectId: "site",
      members: { a: { mode: "plan", model: undefined }, b: { mode: "program", model: undefined } },
    });
  });

  it("repeats the last chat of the project that was asked for", () => {
    expect(suggest(chats, projects, accounts, "app")).toEqual({
      projectId: "app",
      members: { a: { mode: "auto", model: "big" } },
    });
  });

  it("does not carry the freedom to act over to another project", () => {
    const only = [chat("1", "app", 1, { members: [member("a", { mode: "auto" })] })];
    expect(suggest(only, projects, accounts, "site").members).toEqual({ a: { mode: "program", model: undefined } });
  });

  it("leaves out subscriptions that cannot answer now", () => {
    const some = [account("a", "signed_out"), account("b"), account("c")];
    expect(Object.keys(suggest(chats, projects, some).members)).toEqual(["b"]);
  });

  it("chooses the only possible project and the only possible subscription", () => {
    expect(suggest([], [projects[0]!], [account("a"), account("b", "signed_out")])).toEqual({
      projectId: "site",
      members: { a: { mode: "program" } },
    });
  });

  it("chooses nothing when there is a real choice", () => {
    expect(suggest([], projects, accounts)).toEqual({ projectId: undefined, members: {} });
  });
});
