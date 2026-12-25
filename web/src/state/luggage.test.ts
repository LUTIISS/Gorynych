import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Outgoing } from "./outbox";

/** A tab of a browser: its history stays when the page in it is loaded anew, and everything else begins from nothing. */
let tab: { state: unknown; reloads: number; hears: Record<string, () => void>; path: string; opener?: unknown };

function load(lang = "ru") {
  vi.resetModules();
  tab.hears = {};
  const addEventListener = (name: string, hear: () => void) => (tab.hears[name] = hear);
  vi.stubGlobal("document", { documentElement: { lang }, addEventListener, hidden: false });
  vi.stubGlobal("window", {
    addEventListener,
    history: {
      get state() {
        return tab.state;
      },
      replaceState: (state: unknown) => (tab.state = structuredClone(state)),
    },
    location: { pathname: tab.path, reload: () => (tab.reloads += 1) },
    opener: tab.opener,
  });
}

beforeEach(() => {
  tab = { state: null, reloads: 0, hears: {}, path: "/" };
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
    await import("./send");
    const { isHeldBack } = await luggage();
    const holds = (status: Outgoing["status"]) => {
      data.set({ ...data.get(), outbox: [{ key: "k1", chatId: "c1", text: "Уже уходит", to: [], status, after: 0 }] });
      return isHeldBack();
    };
    expect([holds("waiting"), holds("sending"), holds("away"), holds("sent"), holds("failed")]).toEqual([true, true, true, false, false]);
  });
});

describe("unsent words", () => {
  const there = { id: "f1", name: "смета.pdf", size: 3 };

  it("come along, with files that the Mac has and what was chosen beside them", async () => {
    const drafts = await import("./drafts");
    drafts.keepDraft("c1", "Посмотри на ");
    drafts.keeper.write("c1", { files: [there], choice: { kind: "words", once: ["codex"] } });
    const { editNewChat } = await import("./new-chat");
    editNewChat({ projectId: "site", words: "Начни с" });
    (await luggage()).loadAnew("en");
    load("en");
    const next = await import("./drafts");
    expect(next.keeper.drafts.get().c1).toMatchObject({ words: "Посмотри на ", files: [there], choice: { once: ["codex"] } });
    expect((await import("./new-chat")).newChatDraft.get()).toEqual({ projectId: "site", words: "Начни с" });
  });

  it("keep their files in a window of their own, though the page it was taken out of has nothing more to give", async () => {
    Object.assign(tab, { path: "/w/c1", opener: { gorynychGives: () => ({ files: [] }) } });
    load();
    const { keeper } = await import("./drafts");
    keeper.write("c1", { words: "Сравни", files: [there] });
    tab.hears.beforeunload!();
    load();
    const { way } = await import("@/files/files");
    expect((await import("./drafts")).readDraft("c1")).toBe("Сравни");
    expect(way.held.get().c1?.files.map(({ name }) => name)).toEqual(["смета.pdf"]);
  });

  it("lie in the history only while nobody looks at the page, and only when they are nowhere else", async () => {
    tab.state = { fromList: true };
    const { keepDraft } = await import("./drafts");
    const look = (isAway: boolean) => {
      vi.stubGlobal("document", { ...document, hidden: isAway });
      tab.hears.visibilitychange!();
      return JSON.stringify(tab.state);
    };
    (await luggage()).takesAlong("papers", () => ({}));
    expect(look(true)).toBe('{"fromList":true}');
    keepDraft("c1", "В метро");
    expect(look(true)).toContain("В метро");
    expect(look(false)).toBe('{"fromList":true}');
    tab.hears.beforeunload!();
    load();
    expect((await import("./drafts")).readDraft("c1")).toBe("В метро");
    expect(tab.state).toEqual({ fromList: true });
  });

  it("that were sent since do not come back, when the page has only seemed to go", async () => {
    const { keeper } = await import("./drafts");
    keeper.write("c1", { words: "Уже отправлено" });
    // A link to a letter: the browser says that the page goes, and then it stays, and nothing else is said.
    tab.hears.beforeunload!();
    expect(JSON.stringify(tab.state)).toContain("Уже отправлено");
    keeper.take("c1");
    tab.hears.beforeunload!();
    expect(tab.state).toEqual({});
    load();
    expect((await import("./drafts")).readDraft("c1")).toBe("");
  });
});
