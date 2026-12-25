import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { onSchedule } from "../mock/world.ts";
import type { Place } from "./above-places.ts";
import { expect } from "./setup.ts";

const find = async (page: Page, words: string) => {
  await page.getByRole("main").getByLabel(word("Найти настройку", "Find a setting")).first().fill(words);
};

/** What does not work until somebody does something about it, and as much of it as there can be. */
function inNeed(core: MockCore) {
  core.app = { atLogin: false, notices: false };
  core.setUpdate({ version: "0.3.0" });
  core.setOutside({ step: "broken", problem: "the relay is gone" });
  core.setRoom({ left: 1_400_000_000, waiting: 0 });
}

function well(core: MockCore) {
  core.app = undefined;
  core.update = undefined;
  core.setOutside({ step: "open", address: "https://hq.example.com" });
  core.setRoom(undefined);
}

/** The pages of the settings that nobody else goes to, for the checks that go through all of them. */
export const settingsPlaces = (): Place[] => [
  {
    name: "what needs somebody, over the settings",
    path: "/settings",
    before: inNeed,
    act: (page) => expect(page.getByRole("list", { name: word("Нужно внимание", "Needs attention") }).getByRole("listitem")).toHaveCount(5),
  },
  { name: "the settings of the app with a newer version", path: "/settings/app" },
  {
    name: "a setting that is looked for",
    path: "/settings",
    before: well,
    act: async (page) => {
      await find(page, word("звук", "sound"));
      await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
    },
  },
  {
    name: "a setting that is not there",
    path: "/settings",
    act: async (page) => {
      await find(page, word("самолёт", "airplane"));
      await expect(page.getByText(word("Такой настройки нет", "There is no such setting"))).toBeVisible();
    },
  },
  {
    name: "a line that somebody was led to",
    path: "/settings/look#theme",
    act: (page) => expect(page.locator("[data-arrived]")).toHaveCount(1),
  },
  { name: "the settings of notices", path: "/settings/notices" },
  { name: "the settings of the voice", path: "/settings/voice" },
  { name: "the settings of chats", path: "/settings/chats" },
  { name: "the settings of quick replies", path: "/settings/replies" },
  { name: "what is on a schedule", path: "/settings/clock", before: onSchedule },
  { name: "the settings of overviews", path: "/settings/overview" },
  { name: "the settings of tasks", path: "/settings/tasks" },
  { name: "conversations from a terminal, in the settings", path: "/settings/terminal" },
];
