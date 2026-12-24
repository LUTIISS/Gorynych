import { describe, expect, it } from "vitest";
import type { Project, Session } from "@/api/types";
import { byDay, filterOpen, filterSessions, inOrder, inPlace, keyOf, whereOf, withLive } from "./sessions";

const session = (id: string, more: Partial<Session> = {}): Session => ({
  provider: "claude",
  accountId: "claude/own",
  id,
  title: id,
  folder: "/Users/me/Projects/site",
  at: "2026-12-24T10:00:00",
  ...more,
});

const site: Project = { id: "site", name: "site", path: "/Users/me/Projects/site" };
const ids = (sessions: Session[]) => sessions.map(({ id }) => id);

describe("what is open in a terminal", () => {
  it("stands still while somebody works there: the time of those at work changes with every word", () => {
    const working = (id: string, minute: number) => session(id, { live: "working", at: `2026-12-24T10:${minute}:00` });
    const idle = (id: string, minute: number) => session(id, { live: "idle", at: `2026-12-24T09:${minute}:00` });
    expect(ids(inOrder([idle("y", 10), working("б", 10), idle("z", 30), working("а", 20)]))).toEqual(["а", "б", "z", "y"]);
    expect(ids(inOrder([idle("y", 10), working("б", 50), idle("z", 30), working("а", 20)]))).toEqual(["а", "б", "z", "y"]);
  });

  it("does not depend on where two with the same name come in the list", () => {
    const twins = ["2", "1"].map((id) => session(id, { live: "working", title: "Тесты" }));
    expect(ids(inOrder(twins))).toEqual(["1", "2"]);
    expect(ids(inOrder(twins.toReversed()))).toEqual(["1", "2"]);
  });

  it("is brought into a list that was asked for before: begun, ended, or at work now", () => {
    const listed = [session("a", { live: "working" }), session("b", { live: "idle" }), session("c")];
    const now = withLive(listed, [session("b", { live: "working" }), session("new", { live: "idle" })]);
    expect(now.map(({ id, live }) => [id, live])).toEqual([
      ["new", "idle"],
      ["a", undefined],
      ["b", "working"],
      ["c", undefined],
    ]);
    // Nothing has happened to it, so nothing is drawn anew.
    expect(now[3]).toBe(listed[2]);
  });

  it("is told apart by the subscription as well, because every program gives its own names", () => {
    const listed = [session("same"), session("same", { accountId: "codex/own", provider: "codex" })];
    expect(new Set(listed.map(keyOf)).size).toBe(2);
    const now = withLive(listed, [session("same", { live: "idle" })]);
    expect(now.map(({ live }) => live)).toEqual(["idle", undefined]);
  });
});

describe("the place of a conversation", () => {
  it("is its project, with the part of it or the working copy, and otherwise the folder", () => {
    expect(whereOf(session("a"), site)).toBe("site");
    expect(whereOf(session("a", { folder: "/Users/me/Projects/site/web" }), site)).toBe("site/web");
    expect(whereOf(session("a", { folder: "/Users/me/Projects/site-trees/menu" }), site)).toBe("site, копия menu");
    expect(whereOf(session("a", { folder: "/Users/me/logs" }))).toBe("~/logs");
    expect(whereOf(session("a", { folder: "/Users/me" }))).toBe("Домашняя папка");
    expect(whereOf(session("a", { folder: "/Volumes/HDD/old" }))).toBe("/Volumes/HDD/old");
  });
});

describe("finding a conversation", () => {
  const all = [
    session("Меню для кафе", { projectId: "site" }),
    session("Ёлка на главной", { provider: "codex", accountId: "codex/own", folder: "/Users/me/logs" }),
    session("Тесты входа", { live: "working", projectId: "site", accountId: "claude/Работа" }),
    session("Тесты меню", { live: "idle", folder: "/Users/me/logs" }),
  ];

  it("goes by the words of the name and of the place, the program and the project", () => {
    const found = (wanted: Parameters<typeof filterSessions>[1]) => ids(filterSessions(all, wanted, [site]));
    expect(found({})).toHaveLength(4);
    expect(found({ words: "елка" })).toEqual(["Ёлка на главной"]);
    expect(found({ words: "logs меню" })).toEqual(["Тесты меню"]);
    expect(found({ words: "site" })).toEqual(["Меню для кафе", "Тесты входа"]);
    expect(found({ provider: "codex" })).toEqual(["Ёлка на главной"]);
    expect(found({ projectId: "site", words: "меню" })).toEqual(["Меню для кафе"]);
  });

  it("follows the conditions of the page of chats, where a terminal at its prompt needs nobody", () => {
    const open = all.filter(({ live }) => live);
    expect(ids(filterOpen(open, {}))).toHaveLength(2);
    expect(filterOpen(open, { activity: "needs" })).toEqual([]);
    expect(ids(filterOpen(open, { activity: "working" }))).toEqual(["Тесты входа"]);
    expect(ids(filterOpen(open, { activity: "free" }))).toEqual(["Тесты меню"]);
    expect(ids(filterOpen(open, { accountId: "claude/Работа" }))).toEqual(["Тесты входа"]);
    expect(filterOpen(open, { projectId: "site", words: "меню" })).toEqual([]);
  });
});

describe("the list by day", () => {
  it("has what is open now first, then a part for every day, the newest first", () => {
    const { live, days } = byDay([
      session("morning", { at: "2026-12-23T08:00:00" }),
      session("open", { at: "2026-12-01T08:00:00", live: "idle" }),
      session("late", { at: "2026-12-23T23:59:00" }),
      session("next", { at: "2026-12-24T00:01:00" }),
      session("old", { at: "2025-12-23T12:00:00" }),
    ]);
    expect(ids(live)).toEqual(["open"]);
    expect(days.map(({ sessions }) => ids(sessions))).toEqual([["next"], ["late", "morning"], ["old"]]);
  });

  it("stays as it is under the pointer, whatever begins and ends meanwhile", () => {
    const [a, b, c] = [session("a", { live: "working" }), session("b"), session("c", { at: "2026-12-20T10:00:00" })];
    const now = byDay([session("new", { live: "idle" }), { ...a, live: undefined }, b, session("newer", { at: "2026-12-24T11:00:00" })]);
    const { live, days } = inPlace(byDay([a, b, c]), now);
    // It has ended, and has its old place until the pointer has gone. What is not there any more leaves no empty day.
    expect(live.map(({ id, live }) => [id, live])).toEqual([["a", undefined]]);
    expect(days.map(({ sessions }) => ids(sessions))).toEqual([["b"]]);
  });
});
