import { describe, expect, it } from "vitest";
import type { Bounds, BoundsOfAll } from "@/api/types";
import {
  chainOf,
  chainOfNewChat,
  chainOfProject,
  EVERYWHERE,
  hasOwnRules,
  inForce,
  onlySaidTo,
  ownOf,
  type Place,
  raised,
  subjectOf,
  tidy,
  withOwn,
} from "./bounds";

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
    expect(inForce(EVERYWHERE, () => ({}))).toEqual({ finish: "task", from: undefined, never: [], ownBranch: true, words: [] });
  });

  it("has the words of all places, the widest first", () => {
    expect(holds("chats/menu").words).toEqual([
      { place: "everywhere", words: "Коммиты на английском" },
      { place: "projects/site", words: "Миграции не трогай" },
    ]);
  });
});

describe("what is left alone", () => {
  const never = (...set: Bounds[]) => {
    const chain = (["chats/a", "projects/b", "everywhere"] as const).slice(0, set.length) as unknown as Parameters<typeof inForce>[0];
    return inForce(chain, (place) => set[chain.indexOf(place)]!).never;
  };

  it("comes along with a line, and each of them can be said otherwise", () => {
    expect(never({})).toEqual([]);
    expect(never({ finish: "task" })).toEqual([]);
    const usual = ["main", "lose", "keys", "comments", "publish", "money"];
    expect(never({ finish: "files" })).toEqual(usual);
    expect(never({ finish: "ready", never: { main: false, web: true } })).toEqual([...usual.slice(1), "web"]);
    expect(never({ never: { packages: true } })).toEqual(["packages"]);
  });

  it("is said by the nearest place that says anything about it", () => {
    expect(never({}, { never: { main: false } }, { finish: "commit", never: { main: true, web: true } })).not.toContain("main");
    expect(never({ never: { web: false } }, {}, { never: { web: true } })).toEqual([]);
  });

  it("says before there is a line whose branch the work would be done on", () => {
    const ownBranch = (never?: Bounds["never"]) => inForce(["everywhere"], () => ({ never })).ownBranch;
    expect([ownBranch(), ownBranch({ main: false }), ownBranch({ main: true })]).toEqual([true, false, true]);
  });

  it("is only said to a program that does not ask about it", () => {
    expect(onlySaidTo("keys", ["claude", "antigravity", "antigravity"])).toEqual(["antigravity"]);
    expect(onlySaidTo("main", ["claude", "codex", "antigravity"])).toEqual([]);
    expect([hasOwnRules(["claude", "codex"]), hasOwnRules(["claude", "antigravity"])]).toEqual([false, true]);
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
    expect(tidy({ finish: undefined, never: { web: undefined }, words: "  \n" })).toEqual({});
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
    expect(raised({ words: "а", never: { web: true } }, { finish: "files", never: { main: false, web: false } })).toEqual({
      finish: "files",
      never: { main: false, web: true },
      words: "а",
    });
  });
});
