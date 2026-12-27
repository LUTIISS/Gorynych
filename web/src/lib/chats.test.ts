import { describe, expect, it } from "vitest";
import type { Account, Chat, Member, Project, Role, Session } from "@/api/types";
import { type Arranged, arrange, daysLeft, filterChats, inPlace, lately, placeName, placeOf, shownOf, suggest } from "./chats";

const roles: Role[] = [
  { id: "planner", name: "Планировщик", words: "Предлагай.", mode: "plan" },
  { id: "checker", name: "Проверяющий", words: "Проверяй." },
];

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

/** Open in a terminal. */
const open = (id: string, projectId: string | undefined, more: Partial<Session> = {}): Session => ({
  provider: "claude",
  accountId: "a",
  id,
  title: id,
  folder: "/p",
  projectId,
  at: "2026-12-23T11:00:00Z",
  live: "idle",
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

describe("where a chat lives", () => {
  it("is its project, or the folder of one that is not in the list", () => {
    expect(placeName(chat("1", "site", 1), projects)).toBe("site");
    expect(placeName(chat("1", "gone", 1, { place: "/Users/me/Projects/old" }), projects)).toBe("old");
    expect(placeName(chat("1", "gone", 1, { place: "/Users/me" }), projects)).toBe("Домашняя папка");
    expect(placeName(chat("1", "gone", 1), projects)).toBeUndefined();
  });
});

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
    expect([ids(needsMe), groups.flatMap(({ chats }) => chats)]).toEqual([["1"], []]);
  });

  it("has nothing from the trash", () => {
    const thrown = { deletedAt: "2026-12-23T10:00:00Z" };
    const asking = chat("1", "app", 5, { ...thrown, members: [member("a", { state: "waiting" })] });
    const { needsMe, groups } = arrange([asking, chat("2", "app", 6, thrown)], projects);
    expect([...needsMe, ...groups.flatMap(({ chats }) => chats)]).toEqual([]);
  });

  it("does not lose chats of a removed project, and forgets the project when it has none", () => {
    const { groups } = arrange([chat("1", "gone", 5)], projects);
    expect(groups[0]).toMatchObject({ projectId: "gone", project: undefined, chats: [{ id: "1" }] });
    expect(arrange([chat("1", "gone", 5, { archived: true })], projects).groups.map(({ projectId }) => projectId)).toEqual([
      "app",
      "site",
    ]);
  });

  it("puts pinned projects first in the order they were pinned, and those without chats last by name", () => {
    const all = ["empty", "b", "a", "old", "new"].map((id) => ({ id, name: id, path: `/p/${id}` }));
    const chats = [chat("1", "old", 1), chat("2", "new", 9)];
    const order = (pinned: string[]) => arrange(chats, all, pinned).groups.map(({ projectId }) => projectId);
    expect(order([])).toEqual(["new", "old", "a", "b", "empty"]);
    expect(order(["empty", "old"])).toEqual(["empty", "old", "new", "a", "b"]);
  });

  it("shows what has ended while the person was away once, over the projects, until it was looked at", () => {
    const away = { since: "2026-12-23T10:20:00Z", until: "2026-12-23T10:52:00Z" };
    const atWork = { unread: true, members: [member("a", { state: "working" })] };
    const all = [
      chat("before", "app", 10, { unread: true }),
      chat("ended", "app", 30, { unread: true }),
      chat("later", "site", 40, { unread: true, outcome: "failed" }),
      chat("seen", "app", 45),
      chat("works", "app", 50, atWork),
      chat("asks", "app", 55, { unread: true, members: [member("a", { state: "waiting" })] }),
      chat("archived", "app", 41, { unread: true, archived: true }),
      chat("now", "app", 58, { unread: true }),
    ];
    const { needsMe, meanwhile, groups } = arrange(all, projects, [], [], away);
    expect([ids(needsMe), ids(meanwhile)]).toEqual([["asks"], ["later", "ended"]]);
    expect(groups.map(({ projectId, chats }) => [projectId, ids(chats)])).toEqual([
      ["app", ["now", "works", "seen", "before"]],
      ["site", []],
    ]);
    // Whoever was here all the time has seen everything come.
    expect(arrange(all, projects).meanwhile).toEqual([]);
    // It was opened a moment ago, and the row stays under the pointer until that goes.
    const now = arrange(all.map((one) => (one.id === "later" ? { ...one, unread: false } : one)), projects, [], [], away);
    expect(ids(now.meanwhile)).toEqual(["ended"]);
    const still = inPlace(arrange(all, projects, [], [], away), now);
    expect(still.meanwhile.map(({ id, unread }) => [id, unread])).toEqual([["later", false], ["ended", true]]);
    // The one that is being read keeps its place until another is opened.
    const reading = arrange(all.map((one) => (one.id === "later" ? { ...one, unread: false } : one)), projects, [], [], { ...away, opened: "later" });
    expect(ids(reading.meanwhile)).toEqual(["later", "ended"]);
    expect(reading.groups.map(({ chats }) => ids(chats))).toEqual([["now", "works", "seen", "before"], []]);
  });

  it("counts a chat that waits as the last change of its project", () => {
    const asking = chat("1", "site", 50, { members: [member("a", { state: "waiting" })] });
    const { groups } = arrange([asking, chat("2", "site", 1), chat("3", "app", 9)], projects);
    expect(groups.map(({ projectId }) => projectId)).toEqual(["site", "app"]);
  });
});

describe("chats that stand over the projects", () => {
  const all = [chat("1", "app", 1), chat("2", "app", 2), chat("3", "site", 3), chat("4", "site", 4), chat("5", "app", 5)];
  const rows = ({ needsMe, meanwhile, kept, byClock, groups }: Arranged) => ({
    needsMe: ids(needsMe),
    meanwhile: ids(meanwhile),
    kept: ids(kept),
    byClock: ids(byClock),
    projects: groups.map(({ chats }) => ids(chats)),
  });
  const at = (chats: Chat[], kept: string[], times: [string, number][] = []) =>
    arrange(chats, projects, [], [], undefined, { kept, byClock: new Map(times) });
  const change = (id: string, more: Partial<Chat>) => all.map((one) => (one.id === id ? { ...one, ...more } : one));
  const waits = { members: [member("a", { state: "waiting" })] };

  it("are the pinned ones as they were pinned, and those by the clock with the next one first, and nowhere else", () => {
    const now = at(all, ["3", "1", "gone"], [["2", 30], ["5", 10], ["1", 1]]);
    expect(rows(now)).toEqual({ needsMe: [], meanwhile: [], kept: ["3", "1"], byClock: ["5", "2"], projects: [[], ["4"]] });
  });

  it("are not there while they wait for the person or lie in the archive, and find their place again", () => {
    expect(rows(at(change("3", waits), ["3"]))).toMatchObject({ needsMe: ["3"], kept: [] });
    expect(rows(at(change("3", { archived: true }), ["3"], [["3", 1]]))).toMatchObject({ kept: [], byClock: [] });
    const away = { since: "2026-12-23T09:00:00Z", until: "2026-12-23T11:00:00Z" };
    const ended = arrange(change("3", { unread: true }), projects, [], [], away, { kept: ["3"], byClock: new Map([["3", 1]]) });
    expect(rows(ended)).toMatchObject({ meanwhile: ["3"], kept: [], byClock: [] });
  });

  it("go there at once under the pointer, because it was the person who pinned them, and back as well", () => {
    const [free, pinned] = [at(all, []), at(all, ["3"])];
    expect(rows(inPlace(free, pinned))).toMatchObject({ kept: ["3"], projects: [["5", "2", "1"], ["4"]] });
    expect(rows(inPlace(pinned, free))).toMatchObject({ kept: [], projects: [["5", "2", "1"], ["3", "4"]] });
    const timed = at(all, [], [["1", 5]]);
    expect(rows(inPlace(free, timed))).toMatchObject({ byClock: ["1"], projects: [["5", "2"], ["4", "3"]] });
    expect(rows(inPlace(timed, free))).toMatchObject({ byClock: [], projects: [["1", "5", "2"], ["4", "3"]] });
  });

  it("stay under the pointer when something else happens to them", () => {
    const before = at(all, ["3"], [["1", 5], ["2", 6]]);
    const later = at(change("3", waits), ["3"], [["1", 9], ["2", 6]]);
    expect(rows(later)).toMatchObject({ needsMe: ["3"], byClock: ["2", "1"] });
    expect(rows(inPlace(before, later))).toMatchObject({ needsMe: [], kept: ["3"], byClock: ["1", "2"] });
  });
});

describe("conversations that are open in a terminal", () => {
  const all = ["empty", "b", "a", "used"].map((id) => ({ id, name: id, path: `/p/${id}` }));
  const names = (sessions: Session[]) => sessions.map(({ id }) => id);

  it("stand in their project, and a project without chats is there because of them, before those where nothing goes on", () => {
    const { groups, elsewhere } = arrange([chat("1", "used", 1)], all, [], [open("x", "b"), open("y", "used"), open("z", undefined)]);
    expect(groups.map(({ projectId, chats, terminal }) => [projectId, ids(chats), names(terminal)])).toEqual([
      ["used", ["1"], ["y"]],
      ["b", [], ["x"]],
      ["a", [], []],
      ["empty", [], []],
    ]);
    expect(names(elsewhere)).toEqual(["z"]);
  });

  it("do not move a project: their time changes with every word", () => {
    const chats = [chat("1", "a", 9), chat("2", "used", 1)];
    const { groups } = arrange(chats, all, [], [open("x", "used", { at: "2027-01-01T00:00:00Z" })]);
    expect(groups.map(({ projectId }) => projectId).slice(0, 2)).toEqual(["a", "used"]);
  });

  it("are not lost when their project has left the list", () => {
    expect(names(arrange([], all, [], [open("x", "gone")]).elsewhere)).toEqual(["x"]);
  });

  it("keep their places under the pointer, with what is new about them, and those that have ended are gone", () => {
    const before = arrange([], all, [], [open("x", "a"), open("y", "a"), open("z", undefined)]);
    const now = arrange([], all, [], [open("new", "a"), open("y", "a", { live: "working" }), open("x", "a"), open("w", undefined)]);
    expect(names(now.groups[0]!.terminal)).toEqual(["y", "new", "x"]);
    const kept = inPlace(before, now);
    expect(names(kept.groups[0]!.terminal)).toEqual(["x", "y"]);
    expect(kept.groups[0]!.terminal[1]!.live).toBe("working");
    expect(kept.elsewhere).toEqual([]);
  });
});

describe("a list under the pointer", () => {
  const rows = ({ needsMe, groups }: Arranged) => [ids(needsMe), ...groups.map(({ chats }) => ids(chats))];

  it("keeps every row in its place while the chats change", () => {
    const before = arrange([chat("1", "app", 5), chat("2", "app", 4), chat("3", "site", 3)], projects);
    const asking = { members: [member("a", { state: "waiting" })] };
    const now = arrange([chat("1", "app", 5), chat("2", "app", 40, asking), chat("3", "site", 50)], projects);
    expect(rows(now)).toEqual([["2"], ["3"], ["1"]]);
    const kept = inPlace(before, now);
    expect(rows(kept)).toEqual([[], ["1", "2"], ["3"]]);
    // The place is the old one, and what is known about the chat is new.
    expect(kept.groups[0]!.chats[1]!.members[0]!.state).toBe("waiting");
  });

  it("shows a chat that was moved to another project there at once", () => {
    const before = arrange([chat("1", "app", 5), chat("2", "app", 4), chat("3", "site", 3)], projects);
    const now = arrange([chat("1", "app", 5), chat("2", "site", 40), chat("3", "site", 3)], projects);
    expect(rows(inPlace(before, now))).toEqual([[], ["1"], ["2", "3"]]);
    // Also when nothing of that project was in the list until now.
    const alone = arrange([chat("1", "app", 5), chat("2", "app", 4)], [projects[1]!]);
    expect(rows(inPlace(alone, now))).toEqual([[], ["1"], ["2", "3"]]);
  });

  it("lets go of what has gone", () => {
    const before = arrange([chat("1", "app", 5), chat("2", "app", 4)], projects);
    const now = arrange([chat("1", "app", 5), chat("2", "app", 4, { archived: true })], [projects[1]!]);
    expect(rows(inPlace(before, now))).toEqual([[], ["1"]]);
  });
});

describe("a project with many chats", () => {
  const many = (count: number) => Array.from({ length: count }, (_, place) => chat(String(place + 1), "app", 30 - place));

  it("shows five, and further down only those that must not be missed", () => {
    expect(ids(shownOf(many(9), () => false))).toEqual(["1", "2", "3", "4", "5"]);
    expect(ids(shownOf(many(9), ({ id }) => id === "8"))).toEqual(["1", "2", "3", "4", "5", "8"]);
  });

  it("never hides a single one: the way to it would take as much room", () => {
    expect(shownOf(many(6), () => false)).toHaveLength(6);
    expect(shownOf(many(7), ({ id }) => id === "7")).toHaveLength(7);
    expect(shownOf(many(7), () => false)).toHaveLength(5);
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
    expect(ids(filterChats(chats, { activity: "clock" }, new Set(["Ёлка на сайте"])))).toEqual(["Ёлка на сайте"]);
    expect(found({ activity: "clock" })).toEqual([]);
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

  it("repeats the last chat, and begins with the mode of new chats whatever the last one had", () => {
    expect(suggest({ chats, projects, accounts, roles }, "auto")).toEqual({
      projectId: "site",
      members: { a: { mode: "auto", model: undefined }, b: { mode: "auto", model: undefined } },
    });
  });

  it("begins with whom the person takes on another Mac while there is no chat here", () => {
    const [claude, codex] = [account("a"), { ...account("b"), provider: "codex" as const }];
    const usual = [{ provider: "codex" as const, model: "big" }, { provider: "antigravity" as const }];
    const known = { projects, accounts: [claude, codex], roles, usual };
    expect(suggest({ ...known, chats: [] }, "plan").members).toEqual({ b: { mode: "plan" } });
    // Whoever is taken here says more than whoever was taken there.
    expect(Object.keys(suggest({ ...known, chats: [chats[0]!] }, "plan").members)).toEqual(["a"]);
  });

  it("repeats the last chat of the project that was asked for", () => {
    // But for the model: that is the usual one, and no single chat decides what is usual.
    expect(suggest({ chats, projects, accounts, roles }, "ask", "app")).toEqual({
      projectId: "app",
      members: { a: { mode: "ask" } },
    });
  });

  it("leaves out subscriptions that cannot answer now", () => {
    const some = [account("a", "signed_out"), account("b"), account("c")];
    expect(Object.keys(suggest({ chats, projects, accounts: some, roles }, "auto").members)).toEqual(["b"]);
  });

  it("chooses the only possible project and the only possible subscription", () => {
    expect(
      suggest({ chats: [], projects: [projects[0]!], accounts: [account("a"), account("b", "signed_out")], roles }, "plan"),
    ).toEqual({
      projectId: "site",
      members: { a: { mode: "plan" } },
    });
  });

  it("brings back a crew in which one checks the others, with its parts, and no part without that", () => {
    const [a, b] = [member("a", { role: "planner" }), member("b", { role: "checker" })];
    const crew = chat("crew", "site", 9, { members: [a, b], check: { by: b.id, rounds: 3 } });
    const known = { projects, accounts, roles };
    expect(suggest({ ...known, chats: [crew] }, "auto")).toEqual({
      projectId: "site",
      members: {
        a: { model: undefined, role: "planner", mode: "plan", before: "auto" },
        b: { model: undefined, role: "checker", mode: "auto" },
      },
      check: { by: "b", rounds: 3 },
    });
    const plain = suggest({ ...known, chats: [{ ...crew, check: undefined }] }, "auto");
    expect([plain.members.a, plain.check]).toEqual([{ model: undefined, role: undefined, mode: "auto" }, undefined]);
    // The one who checks has signed out, and nobody takes over.
    const without = [account("a"), account("b", "signed_out")];
    expect(suggest({ ...known, accounts: without, chats: [crew] }, "auto").check).toBeUndefined();
  });

  it("chooses nothing when there is a real choice", () => {
    expect(suggest({ chats: [], projects, accounts, roles }, "auto")).toEqual({ projectId: undefined, members: {} });
  });
});
