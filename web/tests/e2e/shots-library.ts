import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromLibrary } from "../mock/from-library.ts";
import { expect } from "./setup.ts";

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  only?: "phone" | "desktop";
  size?: { width: number; height: number };
  act?(page: Page, core: MockCore): Promise<void>;
}

const copy = "/skills/yours%3Aux-copy";
const main = (page: Page) => page.getByRole("main");
const button = (page: Page, name: string | RegExp) => main(page).getByRole("button", { name });
const body = (page: Page) => main(page).getByRole("textbox", { name: "Текст для агента" });

/** The person has begun to correct a sentence. */
async function write(page: Page) {
  await button(page, "Править").click();
  await body(page).fill((await body(page).inputValue()).replace("Одна мысль в одной фразе", "Мысль на фразу"));
}
const meanwhile = (core: MockCore) =>
  core.books.write("yours:ux-copy", { "SKILL.md": core.books.textOf("yours:ux-copy").replace("Начни с того,", "Начинай с того,") });

/** The library of skills: reading, writing, the history, and what may be in the way. For the camera. */
export const libraryScenes: Scene[] = [
  { name: "library", path: "/skills", before: fromLibrary },
  { name: "library-none", path: "/skills" },
  { name: "library-filters", path: "/skills?q=тек&program=codex", before: fromLibrary },
  { name: "skill", path: copy, before: fromLibrary, act: (page) => expect(main(page).getByText("Когда браться")).toBeVisible() },
  { name: "skill-smaller", path: copy, only: "desktop", size: { width: 1180, height: 760 }, before: fromLibrary },
  {
    name: "skill-writing",
    path: copy,
    before: fromLibrary,
    act: async (page) => {
      await write(page);
      await main(page).getByRole("textbox", { name: "Что поменялось, если хочешь сказать" }).fill("Короче про фразы");
    },
  },
  {
    name: "skill-changed-meanwhile",
    path: copy,
    before: fromLibrary,
    act: async (page, core) => {
      await write(page);
      meanwhile(core);
      await expect(button(page, "Посмотреть")).toBeVisible();
    },
  },
  {
    name: "skill-both-texts",
    path: copy,
    before: fromLibrary,
    act: async (page, core) => {
      await write(page);
      meanwhile(core);
      await button(page, "Посмотреть").click();
      await expect(button(page, "Сохранить мой")).toBeVisible();
    },
  },
  { name: "skill-history", path: `${copy}/history`, only: "phone", before: fromLibrary },
  {
    name: "skill-version",
    path: `${copy}/history/3`,
    before: fromLibrary,
    act: (page) => expect(main(page).locator("ins").first()).toBeVisible(),
  },
  {
    name: "skill-apart",
    path: "/skills/yours%3Adesign-critique",
    before: fromLibrary,
    act: async (page) => {
      await button(page, "Чем отличаются").click();
      await expect(main(page).locator("ins").first()).toBeVisible();
    },
  },
  { name: "skill-gone", path: "/skills/yours%3Aold-board?kind=gone", before: fromLibrary },
  { name: "skill-command", path: "/skills/yours%3Agoal%2Emd", before: fromLibrary },
  {
    name: "skill-refused",
    path: copy,
    before(core) {
      fromLibrary(core);
      core.books.isShared = true;
    },
    act: async (page) => {
      await main(page).getByRole("switch", { name: "Codex" }).click();
      await expect(main(page).getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "skill-new",
    path: "/skills",
    before: fromLibrary,
    act: async (page) => {
      await button(page, "Новый скилл").first().click();
      await page.getByRole("dialog").getByRole("textbox", { name: "Имя" }).fill("weekly-plan");
    },
  },
  { name: "skills-in-settings", path: "/settings#skills", before: fromLibrary },
  {
    name: "skills-in-search",
    path: "/chats?open=search&for=ux",
    before: fromLibrary,
    act: (page) => expect(page.getByRole("group", { name: "Скиллы" })).toBeVisible(),
  },
];
