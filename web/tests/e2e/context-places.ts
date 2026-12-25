import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { earlier } from "../mock/world.ts";
import type { Place } from "./above-places.ts";
import { expect } from "./setup.ts";

const MINUTE = 60_000;

/** One of each kind: well, with very many notes, away, not allowed, and with a name that fits nowhere. */
export function someContext(core: MockCore) {
  const own = ["/Users/me/Notes", "/Volumes/Archive/Plans", "/Users/me/Documents/Client"];
  const long = "/Users/me/Obsidian/one_very_long_name_of_a_folder_that_does_not_fit_into_any_line_whatever_you_do/Calls";
  core.state.projects.find(({ id }) => id === "gorynych")!.sources = own;
  core.state.sources = ["/Users/me/Everything", long];
  Object.assign(core.above.folders, {
    "/Users/me/Notes": { notes: 21, changed: earlier(5 * MINUTE), read: { at: earlier(12 * MINUTE), chatId: "safari", provider: "codex" } },
    "/Volumes/Archive/Plans": { access: "gone", notes: 0, changed: undefined },
    "/Users/me/Documents/Client": { access: "refused", notes: 0, changed: undefined },
    "/Users/me/Everything": { notes: 14_200, most: 6000 },
    [long]: { notes: 0, changed: undefined },
  });
}

/** In the line under the title of a chat. */
export const knownButton = (page: Page) =>
  page.locator("header").getByRole("button", { name: word(/с контекстом$/, /context folders?$/) });

/** Folders with context, for the checks that go through all pages. */
export const contextPlaces = (): Place[] => [
  { name: "no folder with context yet", path: "/settings/context" },
  { name: "folders with context in the settings", path: "/settings/context", before: someContext },
  {
    name: "folders with context on the page of a project",
    path: "/project/gorynych#context",
    // The Mac looks into them first, and who has read is a link.
    act: (page) => expect(page.getByRole("link", { name: word(/^Codex читал/, /^Codex read here/) })).toBeVisible(),
  },
  {
    name: "what the agents of a chat know",
    path: "/chat/safari",
    act: async (page) => {
      await knownButton(page).click();
      await expect(page.getByRole("menu")).toContainText("Notes");
    },
    part: "[role=menu]",
  },
];
