import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";

export const modeButton = (page: Page) => page.getByRole("button", { name: word(/^Режим/, /^Mode:/) });
export const panel = (page: Page) => page.getByRole("dialog", { name: word("Границы", "Boundaries") });
export const line = (page: Page, name: string) => page.getByRole("radiogroup", { name: word("Где остановится", "Where it stops") }).getByRole("radio", { name, exact: true });
export const ownWords = (page: Page) => page.getByRole("textbox", { name: word("Своими словами", "In your own words") });

/** One of the things that an agent can leave alone. */
export const leaves = (page: Page, name: string) =>
  page.getByRole("list", { name: word("Чего не трогает", "What it leaves alone") }).getByRole("switch", { name: new RegExp(`^${name}`) });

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

/** An agent that asks about nothing has met its boundaries three times. */
export function someRefusals(core: MockCore, chatId: string) {
  someBounds(core, chatId);
  const actor = core.actor(chatId);
  const tool = word("Команда", "Command");
  actor.say(word("Причина в пределе размера на сервере. Поправил и проверил.", "The reason is a size limit on the server. Fixed and checked."));
  actor.refused({ tool, title: "git push origin main", beyond: ["push_main"] });
  actor.tool(tool, "git switch -c fix-upload && git push -u origin fix-upload");
  actor.refused({ tool, title: "gh pr merge 42", beyond: ["ready", "merge"] });
  actor.refused({ tool, title: "echo $(git push", beyond: ["unclear"] });
  actor.say(word("Черновик пул-реквеста #42 открыт.", "Draft pull request #42 is open."));
  actor.finish();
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
  { name: "what an agent was refused, in the chat", path: "/chat/video", before: (core: MockCore) => someRefusals(core, "video") },
  { name: "how far agents go in a project", path: "/chats?open=bounds&for=projects%2Fgorynych" },
  { name: "how far agents go, in the settings", path: "/settings/bounds" },
];
