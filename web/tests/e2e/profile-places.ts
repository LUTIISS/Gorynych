import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";

interface Place {
  name: string;
  path: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
  /** Only this part is looked at. What is behind an open menu cannot be reached, and axe does not know it. */
  part?: string;
}

const FILE = { name: "Profile.gorynych", mimeType: "application/octet-stream", buffer: Buffer.from("PK") };
const longWord = () =>
  word(
    "Перепроверить_выгрузку_отчёта_с_очень_длинным_именем_без_единого_пробела_в_нём",
    "Check_the_export_of_the_report_with_a_very_long_name_and_not_a_single_space_in_it",
  );

/** Somebody who has worked here for a few months, and whose words are long. */
export async function withProfile(page: Page, core: MockCore) {
  core.profile.fill();
  const { mirror } = core.profile.profile;
  mirror.phrases.push({ words: longWord(), by: "said", times: 5 });
  mirror.asks.push({ words: longWord(), provider: "antigravity", times: 5, of: 5 });
  mirror.skills.push({ name: longWord().toLowerCase(), times: 3 });
  await page.reload();
  await expect(page.getByRole("region", { name: word("Профиль", "Profile"), exact: true }).locator("dl").first()).toBeVisible();
}

export const chooseFile = async (page: Page) => {
  const dialog = page.getByRole("dialog");
  await dialog.locator("input[type=file]").setInputFiles(FILE);
  await expect(dialog.getByRole("list", { name: word("Что придёт", "What comes") })).toBeVisible();
  return dialog;
};

/** The profile, for the checks that go through all pages. What a place needs is made in `act`: they go round twice. */
export const profilePlaces = (): Place[] => [
  { name: "a profile of somebody new", path: "/settings/profile" },
  { name: "how somebody works", path: "/settings/profile", act: withProfile },
  {
    name: "what can be done with a phrase of the profile",
    path: "/settings/profile",
    part: "[role=menu]",
    act: async (page, core) => {
      await withProfile(page, core);
      await page.getByRole("button", { name: word("Что сделать: Запушь", "What to do with Push it") }).click();
    },
  },
  {
    name: "what goes into the file",
    path: "/settings/profile?open=profile-save",
    act: async (page, core) => {
      core.profile.fill();
      await page.reload();
      await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(11);
    },
  },
  { name: "a profile that has yet to be chosen", path: "/settings/profile?open=profile" },
  {
    name: "what comes with a profile",
    path: "/settings/profile?open=profile",
    act: async (page, core) => {
      // Of its rules one has a name that no line can hold.
      const last = core.profile.inside.items.at(-1)!;
      last.id = `github/${longWord()}`;
      const dialog = await chooseFile(page);
      await dialog.getByRole("button", { name: word(/^Вид/, /^Look/) }).click();
      await dialog.getByRole("button", { name: word("Прочитать", "Read"), exact: true }).last().click();
    },
  },
  {
    name: "what was taken from a profile",
    path: "/settings/profile",
    act: async (page, core) => {
      core.profile.profile.taken = { at: new Date().toISOString(), parts: { phrases: 12, roles: 3, skills: 2, look: 4, keys: 1, clock: 2, allowed: 5 } };
      await page.reload();
      await expect(page.getByRole("main").getByRole("button", { name: word("Вернуть как было", "Put it back") })).toBeVisible();
    },
  },
];
