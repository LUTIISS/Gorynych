import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { crew, onSchedule } from "../mock/world.ts";
import { expect } from "./setup.ts";
import { choose, lanes, setUp, slash } from "./steps.ts";

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  only?: "phone" | "desktop";
  act?(page: Page, core: MockCore): Promise<void>;
}

const settings = (id: string) => async (page: Page) => {
  await page.evaluate((id) => document.querySelector(`[data-section=${id}]`)?.scrollIntoView(), id);
  if (id === "skills") await expect(page.getByRole("region", { name: word("Скиллы и команды", "Skills and commands") })).toBeVisible();
};

/** Parts, checks, the slash, what could be said next and the clock, for the camera. */
export const togetherScenes: Scene[] = [
  {
    name: "check",
    path: "/chat/crew",
    before: (core) => void crew(core),
    act: (page) => expect(lanes(page, "Codex").last()).toContainText(word("Принято", "Approved")),
  },
  {
    name: "check-goes-on",
    path: "/chat/crew",
    before: (core) => void crew(core, true),
    act: async (page, core) => {
      await expect(lanes(page, "Claude").last()).toContainText(word("Думает", "Thinking"));
      core.actor("crew", 0).say(word("Номера стоят внизу по центру, на первой странице их нет.", "The numbers are centered at the bottom, and the first page has none."));
      core.actor("crew", 0).finish();
      await expect(lanes(page, "Codex").last()).toContainText(word("Думает", "Thinking"));
      core.actor("crew", 1).tool("Команда", "git diff");
      core.actor("crew", 1).write(word("Смотрю, что с номерами на длинной таблице", "Checking the numbers on a long table"));
      await expect(page.getByText(word("Смотрю, что с номерами", "Checking the numbers"))).toBeVisible();
    },
  },
  {
    name: "new-chat-check",
    path: "/new?project=gorynych",
    act: async (page) => {
      await setUp(page, word("Claude Основная", "Claude Main"));
      await choose(page, word("Роль: Claude Основная", "Role: Claude Main"), word("Исполнитель", "Builder"));
      await setUp(page, word("Claude Основная", "Claude Main"));
      await setUp(page, word("Codex Основная", "Codex Main"));
      await choose(page, word("Роль: Codex Основная", "Role: Codex Main"), word("Проверяющий", "Reviewer"));
      await page.getByRole("switch", { name: word(/^Проверять остальных/, /^Review the others/) }).click();
    },
  },
  {
    name: "role",
    path: "/settings#roles",
    act: (page) => page.getByRole("list", { name: word("Роли", "Roles") }).getByRole("button", { name: word(/^Дизайнер/, /^Designer/) }).click(),
  },
  { name: "slash", path: "/chat/safari", act: (page) => slash(page) },
  { name: "slash-letters", path: "/chat/safari", act: (page) => slash(page, "re") },
  {
    name: "bubbles",
    path: "/chat/crew",
    before(core) {
      crew(core).check = undefined;
      core.setMember(core.actor("crew", 0).id, { suggestion: word("Закоммить экспорт", "Commit the export") });
    },
    act: (page) => expect(page.getByRole("group", { name: word("Что сказать дальше", "What to say next") })).toBeVisible(),
  },
  {
    name: "clock",
    path: "/chat/safari",
    before: onSchedule,
    act: (page) => page.getByRole("button", { name: word(/^Повторяется/, /^Repeated/) }).click(),
  },
  {
    name: "said-by-clock",
    path: "/chat/safari",
    before: onSchedule,
    act: async (page, core) => {
      await expect(lanes(page, "Codex").last()).toBeVisible();
      core.sayByClock("tests");
      await expect(page.getByText(word("По расписанию", "On schedule"))).toBeAttached();
    },
  },
  { name: "settings-roles", path: "/settings", act: settings("roles") },
  { name: "settings-skills", path: "/settings", act: settings("skills") },
  { name: "settings-phrases", path: "/settings", before: onSchedule, act: settings("bubbles") },
];
