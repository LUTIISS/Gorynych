import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromLibrary } from "../mock/from-library.ts";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";
import { openFilters } from "./steps.ts";

interface Place {
  name: string;
  path: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
  /** Only this part is looked at. What is behind an open menu cannot be reached, and axe does not know it. */
  part?: string;
}

const copy = "/skills/yours%3Aux-copy";
const awkward = () =>
  word(
    "очень_длинное_слово_без_единого_пробела_которое_не_помещается_ни_на_одном_телефоне_в_мире.tsx",
    "a_very_long_word_without_a_single_space_in_it_that_does_not_fit_on_any_phone_in_the_world.tsx",
  );

const main = (page: Page) => page.getByRole("main");
const edit = (page: Page) => main(page).getByRole("button", { name: word("Править", "Edit") }).click();
const body = (page: Page) => main(page).getByRole("textbox", { name: word("Текст для агента", "Text for the agent") });

/** The library of skills, for the checks that go through all pages. */
export const libraryPlaces = (): Place[] => [
  { name: "the library before there is any skill", path: "/skills" },
  {
    name: "the library",
    path: "/skills?program=claude",
    before(core) {
      fromLibrary(core);
      core.books.write("yours:screens", {
        "SKILL.md": `---\nname: ${awkward()}\ndescription: ${awkward()} ${awkward()}\n---\n\n# ${awkward()}\n\n${awkward()}\n`,
        [`references/${awkward()}`]: "x",
      });
    },
    act: (page) => expect(main(page).getByRole("list", { name: word("Скиллы", "Skills") })).toBeVisible(),
  },
  {
    name: "what skills are narrowed by",
    path: "/skills?kind=apart&program=claude&of=*",
    part: "[role=menu], [role=dialog]",
    act: openFilters,
  },
  {
    name: "a skill",
    path: copy,
    act: async (page) => {
      await main(page).getByRole("button", { name: word("Целиком", "Show all") }).click();
      await main(page).getByRole("button", { name: word("Ещё 2 файла", "2 more files") }).click();
    },
  },
  {
    name: "a skill with awkward names",
    path: "/skills/yours%3Ascreens",
    act: (page) => main(page).getByRole("button", { name: word("Ещё 1 файл", "1 more file") }).click(),
  },
  {
    name: "what can be done with a skill",
    path: copy,
    part: "[role=menu]",
    act: (page) => main(page).getByRole("button", { name: word("Действия со скиллом ux-copy", "Actions for the skill ux-copy") }).click(),
  },
  {
    name: "writing in a skill",
    path: copy,
    act: async (page, core) => {
      await edit(page);
      await main(page).getByRole("button", { name: word(/^Ещё в шапке/, /^Also in the header/) }).click();
      await body(page).fill(`${await body(page).inputValue()}\n${awkward()}`);
      core.failures.push({ request: "PUT /api/library", how: "refuse", problem: `${word("Не записалось", "Could not be written")}: ${awkward()}` });
      await main(page).getByRole("button", { name: word(/^Сохранить/, /^Save/) }).click();
      await expect(main(page).getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "a skill that somebody else has changed",
    path: copy,
    act: async (page, core) => {
      await edit(page);
      await body(page).fill(`${await body(page).inputValue()}\n${awkward()}`);
      core.books.write("yours:ux-copy", { "SKILL.md": `${core.books.textOf("yours:ux-copy")}\n${word("Ещё одна строка.", "One more line.")}\n` });
      await main(page).getByRole("button", { name: word("Посмотреть", "Take a look") }).click();
      await expect(main(page).getByRole("button", { name: word("Сохранить мой", "Save mine") })).toBeVisible();
    },
  },
  { name: "the history of a skill", path: `${copy}/history` },
  {
    name: "one version of a skill",
    path: `${copy}/history/3`,
    act: (page) => expect(main(page).getByRole("region", { name: word("Что изменилось в SKILL.md", "What changed in SKILL.md") })).toBeVisible(),
  },
  {
    name: "copies that have gone apart",
    path: "/skills/yours%3Adesign-critique",
    act: async (page) => {
      await main(page).getByRole("button", { name: word("Чем отличаются", "How they differ") }).click();
      await expect(main(page).locator("ins").first()).toBeVisible();
    },
  },
  { name: "a deleted skill", path: "/skills/yours%3Aold-board?kind=gone" },
  { name: "a command", path: "/skills/yours%3Agoal%2Emd" },
  {
    name: "a new skill",
    path: "/skills",
    act: async (page) => {
      await main(page).getByRole("button", { name: word("Новый скилл", "New skill") }).first().click();
      const form = page.getByRole("dialog", { name: word("Новый скилл", "New skill") });
      await form.getByRole("textbox", { name: word("Имя", "Name") }).fill(word("два слова", "two words"));
      await form.getByRole("textbox", { name: word("Когда его брать", "When to use it") }).fill(awkward());
      await form.getByRole("button", { name: word("Создать", "Create") }).click();
      await expect(form.getByRole("alert")).toBeVisible();
    },
  },
];
