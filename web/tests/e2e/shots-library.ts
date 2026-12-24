import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromLibrary } from "../mock/from-library.ts";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";
import { openFilters } from "./steps.ts";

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
const body = (page: Page) => main(page).getByRole("textbox", { name: word("Текст для агента", "Text for the agent") });

/** The person has begun to correct a sentence. */
async function write(page: Page) {
  await button(page, word("Править", "Edit")).click();
  await body(page).fill((await body(page).inputValue()).replace(word("Одна мысль в одной фразе", "One thought in one sentence"), word("Мысль на фразу", "One thought per sentence")));
}
const meanwhile = (core: MockCore) =>
  core.books.write("yours:ux-copy", { "SKILL.md": core.books.textOf("yours:ux-copy").replace(word("Начни с того,", "Begin with what"), word("Начинай с того,", "Start with what")) });

/** The library of skills: reading, writing, the history, and what may be in the way. For the camera. */
export const libraryScenes: Scene[] = [
  { name: "library", path: "/skills", before: fromLibrary },
  { name: "library-none", path: "/skills" },
  { name: "library-filters", path: `/skills?q=${word("тек", "te")}&program=codex`, before: fromLibrary },
  { name: "library-filters-open", path: "/skills?kind=apart&program=codex", before: fromLibrary, act: openFilters },
  { name: "skill", path: copy, before: fromLibrary, act: (page) => expect(main(page).getByText(word("Когда браться", "When to use it"))).toBeVisible() },
  { name: "skill-smaller", path: copy, only: "desktop", size: { width: 1180, height: 760 }, before: fromLibrary },
  {
    name: "skill-writing",
    path: copy,
    before: fromLibrary,
    act: async (page) => {
      await write(page);
      await main(page).getByRole("textbox", { name: word("Что поменялось, если хочешь сказать", "What changed, if you want to say") }).fill(word("Короче про фразы", "Shorter about sentences"));
    },
  },
  {
    name: "skill-changed-meanwhile",
    path: copy,
    before: fromLibrary,
    act: async (page, core) => {
      await write(page);
      meanwhile(core);
      await expect(button(page, word("Посмотреть", "Take a look"))).toBeVisible();
    },
  },
  {
    name: "skill-both-texts",
    path: copy,
    before: fromLibrary,
    act: async (page, core) => {
      await write(page);
      meanwhile(core);
      await button(page, word("Посмотреть", "Take a look")).click();
      await expect(button(page, word("Сохранить мой", "Save mine"))).toBeVisible();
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
      await button(page, word("Чем отличаются", "How they differ")).click();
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
      await button(page, word("Новый скилл", "New skill")).first().click();
      await page.getByRole("dialog").getByRole("textbox", { name: word("Имя", "Name") }).fill("weekly-plan");
    },
  },
  { name: "skills-in-settings", path: "/settings#skills", before: fromLibrary },
  {
    name: "skills-in-search",
    path: "/chats?open=search&for=ux",
    before: fromLibrary,
    act: (page) => expect(page.getByRole("group", { name: word("Скиллы", "Skills") })).toBeVisible(),
  },
];
