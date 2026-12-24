import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { crew, onSchedule } from "../mock/world.ts";
import { expect } from "./setup.ts";
import { choose, messageBox, setUp, slash } from "./steps.ts";

interface Place {
  name: string;
  path: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
}

/** Everything about working together, for the checks that go through all pages. */
export const togetherPlaces: Place[] = [
  {
    name: "a chat in which one checks the others",
    path: "/chat/crew",
    before(core) {
      crew(core);
      onSchedule(core);
    },
    act: (page) => page.getByRole("button", { name: /^Codex вернул на доработку/ }).click(),
  },
  {
    name: "a new chat with parts and a check",
    path: "/new?project=gorynych",
    act: async (page) => {
      await setUp(page, "Codex Основная");
      await choose(page, "Роль: Codex Основная", "Проверяющий");
      await choose(page, "Кто проверяет", "Codex Основная");
    },
  },
  {
    name: "the settings of a chat with a check",
    path: "/chat/crew?open=settings",
    act: (page) => expect(page.getByRole("switch", { name: /^Проверять остальных/ })).toBeChecked(),
  },
  {
    name: "writing a part",
    path: "/settings#roles",
    act: (page) => page.getByRole("list", { name: "Роли" }).getByRole("button", { name: /^Проверяющий/ }).click(),
  },
  { name: "what can be called", path: "/chat/safari", act: (page) => slash(page) },
  {
    name: "a call that only one knows",
    path: "/chat/safari",
    act: async (page) => {
      await slash(page, "code");
      await page.keyboard.press("Tab");
      await expect(messageBox(page)).toHaveValue("/code-review ");
    },
  },
  {
    name: "the clock",
    path: "/chat/safari",
    act: (page) => page.getByRole("button", { name: /^Повторяется/ }).click(),
  },
  {
    name: "an own rhythm of the clock",
    path: "/chat/video",
    act: async (page, core) => {
      core.state.repeats[1]!.on = true;
      core.push({ type: "repeats", repeats: core.state.repeats });
      await page.getByRole("button", { name: /^Повторяется/ }).click();
      await page.getByRole("radio", { name: "Своё" }).check();
    },
  },
  {
    name: "the settings of parts, skills, phrases and the clock",
    path: "/settings#skills",
    act: (page) => expect(page.getByRole("region", { name: "Скиллы и команды" })).toBeVisible(),
  },
];
