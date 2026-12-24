import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromLibrary } from "../mock/from-library.ts";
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

const copy = "/skills/yours%3Aux-copy";
const awkward = "очень_длинное_слово_без_единого_пробела_которое_не_помещается_ни_на_одном_телефоне_в_мире.tsx";

const main = (page: Page) => page.getByRole("main");
const edit = (page: Page) => main(page).getByRole("button", { name: "Править" }).click();
const body = (page: Page) => main(page).getByRole("textbox", { name: "Текст для агента" });

/** The library of skills, for the checks that go through all pages. */
export const libraryPlaces: Place[] = [
  { name: "the library before there is any skill", path: "/skills" },
  {
    name: "the library",
    path: "/skills?program=claude",
    before(core) {
      fromLibrary(core);
      core.books.write("yours:screens", {
        "SKILL.md": `---\nname: ${awkward}\ndescription: ${awkward} ${awkward}\n---\n\n# ${awkward}\n\n${awkward}\n`,
        [`references/${awkward}`]: "x",
      });
    },
    act: (page) => expect(main(page).getByRole("list", { name: "Скиллы" })).toBeVisible(),
  },
  {
    name: "a skill",
    path: copy,
    act: async (page) => {
      await main(page).getByRole("button", { name: "Целиком" }).click();
      await main(page).getByRole("button", { name: "Ещё 2 файла" }).click();
    },
  },
  {
    name: "a skill with awkward names",
    path: "/skills/yours%3Ascreens",
    act: (page) => main(page).getByRole("button", { name: "Ещё 1 файл" }).click(),
  },
  {
    name: "what can be done with a skill",
    path: copy,
    part: "[role=menu]",
    act: (page) => main(page).getByRole("button", { name: "Действия со скиллом ux-copy" }).click(),
  },
  {
    name: "writing in a skill",
    path: copy,
    act: async (page, core) => {
      await edit(page);
      await main(page).getByRole("button", { name: /^Ещё в шапке/ }).click();
      await body(page).fill(`${await body(page).inputValue()}\n${awkward}`);
      core.failures.push({ request: "PUT /api/library", how: "refuse", problem: `Не записалось: ${awkward}` });
      await main(page).getByRole("button", { name: /^Сохранить/ }).click();
      await expect(main(page).getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "a skill that somebody else has changed",
    path: copy,
    act: async (page, core) => {
      await edit(page);
      await body(page).fill(`${await body(page).inputValue()}\n${awkward}`);
      core.books.write("yours:ux-copy", { "SKILL.md": `${core.books.textOf("yours:ux-copy")}\nЕщё одна строка.\n` });
      await main(page).getByRole("button", { name: "Посмотреть" }).click();
      await expect(main(page).getByRole("button", { name: "Сохранить мой" })).toBeVisible();
    },
  },
  { name: "the history of a skill", path: `${copy}/history` },
  {
    name: "one version of a skill",
    path: `${copy}/history/3`,
    act: (page) => expect(main(page).getByRole("region", { name: "Что изменилось в SKILL.md" })).toBeVisible(),
  },
  {
    name: "copies that have gone apart",
    path: "/skills/yours%3Adesign-critique",
    act: async (page) => {
      await main(page).getByRole("button", { name: "Чем отличаются" }).click();
      await expect(main(page).locator("ins").first()).toBeVisible();
    },
  },
  { name: "a deleted skill", path: "/skills/yours%3Aold-board?kind=gone" },
  { name: "a command", path: "/skills/yours%3Agoal%2Emd" },
  {
    name: "a new skill",
    path: "/skills",
    act: async (page) => {
      await main(page).getByRole("button", { name: "Новый скилл" }).first().click();
      const form = page.getByRole("dialog", { name: "Новый скилл" });
      await form.getByRole("textbox", { name: "Имя" }).fill("два слова");
      await form.getByRole("textbox", { name: "Когда его брать" }).fill(awkward);
      await form.getByRole("button", { name: "Создать" }).click();
      await expect(form.getByRole("alert")).toBeVisible();
    },
  },
];
