import { describe, expect, it } from "vitest";
import type { Bounds, BoundsOfAll } from "@/api/types";
import { chainOf, chainOfNewChat, chainOfProject, EVERYWHERE, inForce, ownOf, type Place, raised, subjectOf, tidy, withOwn } from "./bounds";

const all: BoundsOfAll = {
  everywhere: { finish: "commit", words: "Коммиты на английском" },
  projects: { site: { words: "Миграции не трогай" } },
  chats: { menu: { finish: "draft" }, old: { finish: "task" } },
};
const chats = ["menu", "old", "plain"].map((id) => ({ id, projectId: "site" }));
const own = (place: Place): Bounds => ownOf(all, place);
const holds = (subject: string | null) => inForce(chainOf(subject, chats as never)!, own);

describe("what holds in a place", () => {
  it("is its own line, or the next one above it", () => {
    expect(holds("chats/menu")).toMatchObject({ finish: "draft", from: "chats/menu" });
    expect(holds("chats/plain")).toMatchObject({ finish: "commit", from: "everywhere" });
    // A chat can do without the line of everything.
    expect(holds("chats/old")).toMatchObject({ finish: "task", from: "chats/old" });
    expect(inForce(EVERYWHERE, () => ({}))).toEqual({ finish: "task", from: undefined, words: [] });
  });

  it("has the words of all places, the widest first", () => {
    expect(holds("chats/menu").words).toEqual([
      { place: "everywhere", words: "Коммиты на английском" },
      { place: "projects/site", words: "Миграции не трогай" },
    ]);
  });
});

describe("the address of the dialog", () => {
  it("leads back to the same places", () => {
    for (const chain of [EVERYWHERE, chainOfProject("site"), chainOfNewChat("site"), chainOfNewChat(undefined), chainOf("chats/menu", chats as never)!]) {
      expect(chainOf(subjectOf(chain) ?? null, chats as never)).toEqual(chain);
    }
    expect(chainOf("chats/gone", chats as never)).toBeUndefined();
  });
});

describe("a change", () => {
  it("keeps nothing that is not set", () => {
    expect(tidy({ finish: undefined, words: "  \n" })).toEqual({});
    expect(withOwn(all, "chats/menu", {}).chats).toEqual({ old: { finish: "task" } });
    expect(withOwn(all, "projects/new", { finish: "files", words: " a " }).projects).toEqual({
      ...all.projects,
      new: { finish: "files", words: "a" },
    });
    expect(withOwn(all, "everywhere", {}).everywhere).toEqual({});
  });

  it("goes one place up without taking the words away that are there", () => {
    expect(raised({ finish: "draft", words: "Макеты не удаляй" }, { finish: "files", words: "Миграции не трогай" })).toEqual({
      finish: "draft",
      words: "Миграции не трогай\nМакеты не удаляй",
    });
    expect(raised({ words: "а" }, { finish: "files" })).toEqual({ finish: "files", words: "а" });
  });
});
