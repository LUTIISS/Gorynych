import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Outgoing } from "./outbox";

/** A tab of a browser: its history stays when the page in it is loaded anew, and everything else begins from nothing. */
let tab: { state: unknown; reloads: number };

function load(lang = "ru", opener: object | null = null) {
  vi.resetModules();
  vi.stubGlobal("document", { documentElement: { lang } });
  vi.stubGlobal("window", {
    opener,
    history: {
      get state() {
        return tab.state;
      },
      replaceState: (state: unknown) => (tab.state = structuredClone(state)),
    },
    location: { reload: () => (tab.reloads += 1) },
  });
}

beforeEach(() => {
  tab = { state: null, reloads: 0 };
  load();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const luggage = () => import("./luggage");
const spoken = async () => (await import("@/lib/language")).language;

describe("a page that loads itself anew", () => {
  it("finds what it has packed, once, and leaves nothing of it in the history", async () => {
    tab.state = { fromList: true };
    const old = await luggage();
    expect(old.takesAlong("roles", () => ["начатая роль"])).toBeUndefined();
    old.loadAnew("en");
    expect([tab.reloads, old.isLeaving()]).toEqual([1, true]);
    load("en");
    const next = await luggage();
    expect(next.takesAlong("roles", () => [])).toEqual(["начатая роль"]);
    expect(next.takesAlong("lines", () => [])).toBeUndefined();
    expect(tab.state).toEqual({ fromList: true });
    load("en");
    expect((await luggage()).takesAlong("roles", () => [])).toBeUndefined();
  });

  it("does not open what another version has packed, but speaks the language it was loaded for", async () => {
    const old = await luggage();
    old.takesAlong("roles", () => ["начатая роль"]);
    old.loadAnew("en");
    (tab.state as { luggage: { by: string } }).luggage.by = "https://hq.example.com/assets/index-old.js";
    load();
    expect((await luggage()).takesAlong("roles", () => [])).toBeUndefined();
    expect(await spoken()).toBe("en");
  });

  it("is held back by whoever would lose something", async () => {
    const { holdsBack, isHeldBack } = await luggage();
    let isBusy = true;
    holdsBack(() => false);
    holdsBack(() => isBusy);
    expect(isHeldBack()).toBe(true);
    isBusy = false;
    expect(isHeldBack()).toBe(false);
  });
});

describe("the language of a page", () => {
  it("is the one that the service has written into it", async () => {
    expect(await spoken()).toBe("ru");
    load("en");
    expect(await spoken()).toBe("en");
    load("de");
    expect(await spoken()).toBe("ru");
  });

  it("is the one it was loaded for, though a kept copy of it is older", async () => {
    (await luggage()).loadAnew("en");
    load("ru");
    expect(await spoken()).toBe("en");
    // The next time it is what the page says again.
    load("ru");
    expect(await spoken()).toBe("ru");
  });
});

describe("a message", () => {
  it("holds the page until it has left, also in the moment between its files and its own way", async () => {
    const { data } = await import("./data");
    const { isHeldBack } = await luggage();
    const holds = (status: Outgoing["status"]) => {
      data.set({ ...data.get(), outbox: [{ key: "k1", chatId: "c1", text: "Уже уходит", to: [], status, after: 0 }] });
      return isHeldBack();
    };
    expect([holds("waiting"), holds("sending"), holds("sent"), holds("failed")]).toEqual([true, true, false, false]);
  });
});

describe("unsent words", () => {
  const there = { id: "f1", name: "смета.pdf", size: 3 };
  const file = new File(["abc"], "смета.pdf");

  it("come along, and so do files that the Mac has", async () => {
    const drafts = await import("./drafts");
    drafts.keepDraft("c1", "Посмотри на ");
    drafts.keepFiles("c1", [{ file, name: "смета.pdf", there }]);
    const { editNewChat } = await import("./new-chat");
    editNewChat({ projectId: "site", words: "Начни с" });
    (await luggage()).loadAnew("en");
    load("en");
    const next = await import("./drafts");
    expect(next.readDraft("c1")).toBe("Посмотри на ");
    expect(next.readFiles("c1")).toEqual([{ name: "смета.pdf", there }]);
    expect((await import("./new-chat")).newChatDraft.get()).toEqual({ projectId: "site", words: "Начни с" });
  });

  it("of a window come back into the page that has opened it, though that one was loaded anew too", async () => {
    const memory = () => ({ gorynychDrafts: { page: new Map(), windows: new Map(), onTaken: new Set() } });
    const [before, after] = [memory(), memory()];
    before.gorynychDrafts.windows.set("c2", { words: "из другого окна", files: [] });
    load("ru", before);
    (await import("./drafts")).keepDraft("c1", "в окне");
    (await luggage()).loadAnew("en");
    load("en", after);
    expect((await import("./drafts")).readDraft("c1")).toBe("в окне");
    // What another window has written is its own business.
    expect([...after.gorynychDrafts.windows.keys()]).toEqual(["c1"]);
  });
});
