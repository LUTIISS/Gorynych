import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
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
  if (id === "skills") await expect(page.getByRole("region", { name: "Скиллы и команды" })).toBeVisible();
};

/** Parts, checks, the slash, what could be said next and the clock, for the camera. */
export const togetherScenes: Scene[] = [
  {
    name: "check",
    path: "/chat/crew",
    before: (core) => void crew(core),
    act: (page) => expect(lanes(page, "Codex").last()).toContainText("Принято"),
  },
  {
    name: "check-goes-on",
    path: "/chat/crew",
    before: (core) => void crew(core, true),
    act: async (page, core) => {
      await expect(lanes(page, "Claude").last()).toContainText("Думает");
      core.actor("crew", 0).say("Номера стоят внизу по центру, на первой странице их нет.");
      core.actor("crew", 0).finish();
      await expect(lanes(page, "Codex").last()).toContainText("Думает");
      core.actor("crew", 1).tool("Команда", "git diff");
      core.actor("crew", 1).write("Смотрю, что с номерами на длинной таблице");
      await expect(page.getByText("Смотрю, что с номерами")).toBeVisible();
    },
  },
  {
    name: "new-chat-check",
    path: "/new?project=gorynych",
    act: async (page) => {
      await setUp(page, "Claude Основная");
      await choose(page, "Роль: Claude Основная", "Исполнитель");
      await setUp(page, "Claude Основная");
      await setUp(page, "Codex Основная");
      await choose(page, "Роль: Codex Основная", "Проверяющий");
      await page.getByRole("switch", { name: /^Проверять остальных/ }).click();
    },
  },
  {
    name: "role",
    path: "/settings#roles",
    act: (page) => page.getByRole("list", { name: "Роли" }).getByRole("button", { name: /^Дизайнер/ }).click(),
  },
  { name: "slash", path: "/chat/safari", act: (page) => slash(page) },
  { name: "slash-letters", path: "/chat/safari", act: (page) => slash(page, "re") },
  {
    name: "bubbles",
    path: "/chat/crew",
    before(core) {
      crew(core).check = undefined;
      core.setMember(core.actor("crew", 0).id, { suggestion: "Закоммить экспорт" });
    },
    act: (page) => expect(page.getByRole("group", { name: "Что сказать дальше" })).toBeVisible(),
  },
  {
    name: "clock",
    path: "/chat/safari",
    before: onSchedule,
    act: (page) => page.getByRole("button", { name: /^Повторяется/ }).click(),
  },
  {
    name: "said-by-clock",
    path: "/chat/safari",
    before: onSchedule,
    act: async (page, core) => {
      await expect(lanes(page, "Codex").last()).toBeVisible();
      core.sayByClock("tests");
      await expect(page.getByText("По расписанию")).toBeAttached();
    },
  },
  { name: "settings-roles", path: "/settings", act: settings("roles") },
  { name: "settings-skills", path: "/settings", act: settings("skills") },
  { name: "settings-phrases", path: "/settings", before: onSchedule, act: settings("bubbles") },
];
