import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";

export const modeButton = (page: Page) => page.getByRole("button", { name: word(/^Режим/, /^Mode/) });
export const panel = (page: Page) => page.getByRole("dialog", { name: word("Границы", "Boundaries") });
export const line = (page: Page, name: string) => page.getByRole("radiogroup", { name: word("Где остановится", "Where it stops") }).getByRole("radio", { name, exact: true });
export const ownWords = (page: Page) => page.getByRole("textbox", { name: word("Своими словами", "In your own words") });

/** From the field of a chat to everything that can be set about how far its agents go. */
export async function openBounds(page: Page) {
  await modeButton(page).click();
  await page.getByRole("menuitem", { name: word("Границы", "Boundaries") }).click();
  await expect(panel(page)).toBeVisible();
}

/** Something is set in every place, and the agents of this chat ask about nothing. */
export function someBounds(core: MockCore, chatId: string) {
  core.fences.keep("everywhere", "", { words: word("Коммиты и пул-реквесты на английском.", "Commits and pull requests in English.") });
  core.fences.keep("projects", core.chat(chatId).projectId, { finish: "draft", words: word("Миграции не трогай.", "Leave the migrations alone.") });
  for (const { id } of core.chat(chatId).members) core.setMember(id, { mode: "full" });
}

/** For the tests that go through all places. */
export const boundsPlaces = () => [
  {
    name: "how far an agent goes, beside the field",
    path: "/chat/video",
    before: (core: MockCore) => someBounds(core, "video"),
  },
  {
    name: "how far an agent goes, all of it",
    path: "/chat/video",
    act: async (page: Page) => {
      await openBounds(page);
      await line(page, word("Коммит в своей ветке", "A commit on its own branch")).check();
      await ownWords(page).fill(word("Макеты не удаляй.", "Do not delete any mock-ups."));
      await expect(page.getByText(word("Ещё он прочтёт", "It also reads"))).toBeVisible();
    },
  },
  { name: "how far agents go in a project", path: "/chats?open=bounds&for=projects%2Fgorynych" },
  { name: "how far agents go, in the settings", path: "/settings#bounds" },
];
