import { describe, expect, it } from "vitest";
import type { Digest, Item } from "@/api/types";
import { type Edit, edited, holdsWords, lineOf, renamed } from "./edits";

const line = (id: string, text: string, more: Partial<Item> = {}): Item => ({ id, text, done: false, ...more });
const digest = (more: Partial<Digest> = {}): Digest => ({
  lately: [],
  next: [line("n1", "Поднять версию")],
  remember: [line("r1", "Спросить про домен")],
  ...more,
});
const add = (text: string, before = ["n1"]): Edit => ({
  key: "new",
  change: { do: "add", list: "next", text },
  before: new Set(before),
});
const wordsOf = (items: Item[]) => items.map(({ text }) => text);

describe("what the person does to the lists", () => {
  it("shows a new line at the end before the Mac has answered", () => {
    const { next, remember } = edited(digest(), add("Позвонить"));
    expect(wordsOf(next)).toEqual(["Поднять версию", "Позвонить"]);
    expect(next[1]).toMatchObject({ id: "new", byHand: true, done: false });
    expect(wordsOf(remember)).toEqual(["Спросить про домен"]);
  });

  it("does not show a new line twice when the stream has brought it before the answer", () => {
    const told = digest({ next: [line("n1", "Поднять версию"), line("n2", "Позвонить", { byHand: true })] });
    expect(wordsOf(edited(told, add("Позвонить")).next)).toEqual(["Поднять версию", "Позвонить"]);
  });

  it("writes the same words once more when the person does", () => {
    const told = digest({ next: [line("n1", "Поднять версию"), line("n2", "Позвонить", { byHand: true })] });
    expect(wordsOf(edited(told, add("Позвонить", ["n1", "n2"])).next)).toEqual(["Поднять версию", "Позвонить", "Позвонить"]);
  });

  it("ticks a line in either list and leaves its words alone", () => {
    const { next, remember } = edited(digest(), { key: "a", change: { do: "change", id: "r1", done: true } });
    expect(remember[0]).toMatchObject({ text: "Спросить про домен", done: true });
    expect(remember[0]?.byHand).toBeUndefined();
    expect(next[0]?.done).toBe(false);
  });

  it("makes corrected words the person's own, so that no model writes over them", () => {
    const { next } = edited(digest(), { key: "a", change: { do: "change", id: "n1", text: "Поднять номер версии" } });
    expect(next[0]).toMatchObject({ text: "Поднять номер версии", byHand: true, done: false });
  });

  it("takes a line away", () => {
    expect(edited(digest(), { key: "a", change: { do: "drop", id: "n1" } }).next).toEqual([]);
  });
});

describe("a line that has no name yet", () => {
  it("is ticked under its new name once the Mac has given one", () => {
    const tick: Edit = { key: "tick", change: { do: "change", id: "new", done: true } };
    expect(renamed(tick, "new", "n2").change).toEqual({ do: "change", id: "n2", done: true });
  });

  it("does not take other lines along", () => {
    const drop: Edit = { key: "drop", change: { do: "drop", id: "n1" } };
    expect(renamed(drop, "new", "n2")).toBe(drop);
    expect(renamed(add("Позвонить"), "new", "n2")).toEqual(add("Позвонить"));
  });
});

describe("what the Mac has not taken", () => {
  it("is kept when somebody has typed it, and taken back when it was only a press", () => {
    expect(holdsWords(add("Позвонить"))).toBe(true);
    expect(holdsWords({ key: "a", change: { do: "change", id: "n1", text: "Иначе" } })).toBe(true);
    expect(holdsWords({ key: "a", change: { do: "change", id: "n1", done: true } })).toBe(false);
    expect(holdsWords({ key: "a", change: { do: "drop", id: "n1" } })).toBe(false);
  });

  it("is told at the line it is about", () => {
    expect(lineOf(add("Позвонить"))).toBe("new");
    expect(lineOf({ key: "a", change: { do: "change", id: "n1", text: "Иначе" } })).toBe("n1");
  });
});
