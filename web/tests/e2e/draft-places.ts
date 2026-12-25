import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import type { Place } from "./above-places.ts";
import { expect } from "./setup.ts";
import { send } from "./steps.ts";

const long = () =>
  word(
    "Собери главную заново: крупный заголовок, под ним один экран приложения и три строки о том, зачем оно нужно",
    "Put the first page together anew: a large heading, one screen of the app below it, and three lines about what it is for",
  );

/** Two devices have written at the same moment. */
export const writeTwice = (core: MockCore, chatId = "cases") => {
  core.state.begun = [];
  core.unsent.write({ chatId, words: long() });
  core.unsent.write({ chatId, words: word("Собери главную, как договорились", "Put the first page together as we said") });
};

const other = (page: Page) => page.getByRole("group", { name: word(/^Ещё черновик/, /^Another draft/) });

/** What was begun and not sent, for the checks that go through all pages. The chats are left as they were. */
export const draftPlaces = (): Place[] => [
  {
    name: "a second draft over the field",
    path: "/chat/cases",
    act: async (page, core) => {
      writeTwice(core);
      await page.reload();
      await expect(other(page)).toBeVisible();
    },
  },
  {
    name: "chats with something begun",
    path: "/chats",
    act: async (page, core) => {
      writeTwice(core);
      await expect(page.getByRole("main").getByText(word(/^Черновик: /, /^Draft: /)).first()).toBeVisible();
    },
  },
  {
    name: "a message that waits for the connection",
    path: "/chat/cases",
    act: async (page, core) => {
      core.state.begun = [];
      await page.reload();
      core.failures.push({ request: "/messages", how: "drop", times: 2 });
      await send(page, word("Подожду связи", "I wait for the connection"));
      // In the chat, or over the field when a place before this one has left somebody at work there.
      await expect(page.getByText(word("Ждёт связи", "Waiting for a connection"))).toBeVisible();
    },
  },
];

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
}

/** The same for the camera. */
export const draftScenes: Scene[] = [
  { name: "draft-second", path: "/chat/cases", before: writeTwice, act: (page) => expect(other(page)).toBeVisible() },
  {
    name: "draft-list",
    path: "/chats",
    before: (core) => writeTwice(core),
    act: (page) => expect(page.getByRole("main").getByText(word(/^Черновик: /, /^Draft: /)).first()).toBeVisible(),
  },
];
