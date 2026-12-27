import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { chooseFile } from "./profile-places.ts";
import { expect } from "./setup.ts";

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  only?: "phone" | "desktop";
  act?(page: Page, core: MockCore): Promise<void>;
}

const fill = (core: MockCore) => core.profile.fill();
const section = (page: Page) => page.getByRole("region", { name: word("Профиль", "Profile"), exact: true });

/** What makes the app one's own, and how it moves to another Mac. For the camera. */
export const profileScenes: Scene[] = [
  { name: "profile", path: "/settings/profile", before: fill, act: (page) => expect(section(page).locator("dl").first()).toBeVisible() },
  { name: "profile-new", path: "/settings/profile" },
  { name: "profile-save", path: "/settings/profile?open=profile-save", before: fill, act: (page) => expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(11) },
  { name: "profile-choose", path: "/settings/profile?open=profile", before: fill },
  { name: "profile-take", path: "/settings/profile?open=profile", before: fill, act: async (page) => void (await chooseFile(page)) },
  {
    name: "profile-take-read",
    path: "/settings/profile?open=profile",
    before: fill,
    act: async (page) => {
      const dialog = await chooseFile(page);
      await dialog.getByRole("button", { name: word(/^Вид/, /^Look/) }).click();
      await dialog.getByRole("button", { name: word("Прочитать", "Read"), exact: true }).last().click();
      await dialog.getByRole("checkbox", { name: word("Скилл: release-notes", "Skill: release-notes") }).check();
    },
  },
  {
    name: "profile-taken",
    path: "/settings/profile?open=profile",
    before: fill,
    act: async (page) => {
      const dialog = await chooseFile(page);
      await dialog.getByRole("button", { name: word(/^Взять/, /^Take/) }).click();
      await expect(section(page).getByRole("button", { name: word("Вернуть как было", "Put it back") })).toBeVisible();
    },
  },
  {
    name: "profile-clock",
    // On a phone this menu is in the list of the chats.
    only: "desktop",
    path: "/chat/video",
    before(core) {
      core.state.settings.clockIdeas = [
        { text: word("Что нового за ночь?", "What happened overnight?"), rule: { kind: "at", time: "09:30", days: [1, 2, 3, 4, 5] } },
        { text: word("Проверь, проходят ли тесты", "See if the tests pass"), rule: { kind: "every", minutes: 60 } },
      ];
    },
    act: async (page) => {
      await page.getByRole("button", { name: word(/^Действия/, /^Actions/) }).first().click();
      await page.getByRole("menuitem", { name: word("По расписанию", "Schedule") }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
];
