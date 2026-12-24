import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { breakOff, queue } from "../mock/waiting.ts";
import type { Place } from "./above-places.ts";
import { expect } from "./setup.ts";
import { card, editor, rows } from "./waiting-steps.ts";

const PATH = "/chat/queue";
const first = (page: Page) => card(page).locator("[data-words]").first();
const isThere = (page: Page) => expect(first(page)).toBeVisible();
const openMenu = async (page: Page) => {
  await rows(page).first().getByRole("button", { name: word(/^Действия/, /^Actions/) }).click();
  await expect(page.getByRole("menuitem").first()).toBeVisible();
};
const change = async (page: Page) => {
  await first(page).click();
  await expect(editor(page)).toBeVisible();
};

/** What was sent while somebody is at work, for the checks that go through all pages. */
export const waitingPlaces = (): Place[] => [
  { name: "messages that wait", path: PATH, before: queue, act: isThere },
  { name: "what can be done with one that waits", path: PATH, part: "[role=menu]", act: openMenu },
  { name: "one that waits is changed", path: PATH, act: change },
  { name: "the line after a mistake", path: PATH, before: (core) => breakOff(core), act: isThere },
  { name: "the line until the limit is back", path: PATH, before: (core) => core.line.setBack("queue", new Date(Date.now() + 9_000_000).toISOString()), act: isThere },
];

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  only?: "phone" | "desktop";
  act?(page: Page, core: MockCore): Promise<void>;
}

/** The same for the camera. */
export const waitingScenes: Scene[] = [
  { name: "waiting", path: PATH, before: queue, act: isThere },
  {
    name: "waiting-now",
    path: PATH,
    before: queue,
    act: async (page) => {
      await rows(page).first().getByRole("button", { name: word(/^Сейчас/, /^Now/) }).click();
      await expect(rows(page).first()).toContainText(word("Прочтёт, как закончит этот шаг", "Will be read after this step"));
    },
  },
  {
    name: "waiting-together",
    path: PATH,
    before(core) {
      queue(core);
      core.state.settings = { ...core.state.settings, line: "together" };
      const { line = [], members } = core.chat("queue");
      for (const message of line) message.to = members.map(({ id }) => id);
    },
    act: isThere,
  },
  { name: "waiting-change", path: PATH, before: queue, act: change },
  { name: "waiting-menu", path: PATH, before: queue, act: openMenu },
  {
    name: "waiting-broken",
    path: PATH,
    before(core) {
      queue(core);
      setImmediate(() => breakOff(core));
    },
    act: isThere,
  },
  {
    name: "waiting-limit",
    path: PATH,
    before(core) {
      queue(core);
      setImmediate(() => breakOff(core, 9_000_000));
    },
    act: isThere,
  },
];
