import { createElement, type FunctionComponent } from "react";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { Router } from "wouter";
import { TooltipProvider } from "@/components/ui/tooltip";
import { data } from "@/state/data";
import { type Data, emptyData } from "@/state/reduce";
import { places } from "./find";
import type { SettingsSection } from "./map";
import { pages } from "./pages";
import { PhoneList, SideList } from "./settings-list";

/** Drawn without a browser, so what happens after the drawing is not seen here. settings.spec.ts opens each of them in a real one. */
function draw(piece: FunctionComponent, known: Partial<Data> = {}): string {
  data.set({ ...emptyData, ...known });
  return renderToString(createElement(Router, { ssrPath: "/settings", children: createElement(TooltipProvider, null, createElement(piece)) }));
}

const NOW = "2026-12-25T10:00:00.000Z";
const member = { id: "m", chatId: "c", accountId: "claude/own", provider: "claude", accountName: "Основная", mode: "ask", state: "idle", queued: 0 } as const;

/** Something of everything that can be set. */
const all: Partial<Data> = {
  ready: true,
  accounts: [{ id: "claude/own", rev: 1, provider: "claude", name: "Основная", own: true, status: "ready", limits: [], models: [{ id: "small", name: "Haiku" }] }] as unknown as Data["accounts"],
  projects: [{ id: "p", name: "gorynych", path: "/Users/you/gorynych", sources: ["/Users/you/calls"] }] as Data["projects"],
  sources: ["/Users/you/notes"],
  bounds: { everywhere: { finish: "commit" }, projects: { p: { finish: "branch" } }, chats: {} },
  chats: [{ id: "c", rev: 1, projectId: "p", title: "Чат", createdAt: NOW, updatedAt: NOW, archived: false, members: [member], unread: false }],
  roles: [{ id: "checker", name: "Проверяющий", words: "Проверяй чужую работу.", mode: "auto" }],
  repeats: [{ id: "r", chatId: "c", text: "Прогони тесты", rule: { kind: "every", minutes: 30 }, on: true, next: NOW }] as unknown as Data["repeats"],
  settings: { allowed: ["figma/use_figma"], bubbles: ["Запушь"], theme: "dark", palette: "plum", notices: "asks", line: "together", enter: "now" },
  voice: { ready: true, size: 1 },
};

const every = Object.keys(pages) as SettingsSection[];

/** They come only with an answer of the Mac, and nobody answers here. That they do come is seen in settings.spec.ts. */
const LATER = new Set([
  "notices/phone",
  "voice/microphone",
  "devices/outside",
  "devices/near",
  "devices/password",
  "devices/awake",
  "app/login",
  "app/looks",
  "state/programs",
  "state/disk",
  "state/failures",
  "state/report",
]);

describe("the pages of the settings", () => {
  beforeAll(() => {
    // As much of a browser as drawing asks for. The modules are loaded already, and nothing of it is there for them.
    const page = { dataset: {}, clientWidth: 1440, lang: "ru" };
    Object.assign(globalThis, {
      document: { documentElement: page, body: page, hidden: false, visibilityState: "visible", activeElement: null, getElementById: () => null, querySelector: () => null },
      window: { innerWidth: 1440, innerHeight: 900, opener: null, history: { state: null }, location: { href: "http://localhost/", pathname: "/", search: "", hash: "" }, matchMedia: () => ({ matches: false }) },
      matchMedia: () => ({ matches: false }),
    });
  });

  // The wardrobe is loaded only for whoever goes there.
  it.each(every.filter((section) => section !== "wardrobe"))("%s is drawn before anything is known, and with something of everything", (section) => {
    const Page = pages[section] as FunctionComponent;
    expect(draw(Page).length).toBeGreaterThan(0);
    const full = draw(Page, all);
    const lines = places.flatMap((place) => (place.section === section && place.line ? [place.line] : []));
    const missing = lines.filter((line) => !full.includes(`data-setting="${line}"`)).map((line) => `${section}/${line}`);
    expect(missing.filter((line) => !LATER.has(line)), "in find.ts and not on the page. If it only comes with an answer of the Mac, name it in LATER").toEqual([]);
  });

  it("stand in the list, on a phone with how things are", () => {
    const list = draw(PhoneList, all);
    for (const words of ["Тёмная", "Слива", "До коммита", "1 повтор"]) expect(list).toContain(words);
    expect(draw(() => createElement(SideList, { open: "look" }), all).match(/aria-current="page"/g)).toHaveLength(1);
  });
});
