import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { someReplies } from "../mock/replies.ts";
import { crew, onSchedule } from "../mock/world.ts";
import { expect } from "./setup.ts";
import { askWhy, choose, messageBox, nextWords, setUp, slash } from "./steps.ts";

interface Place {
  name: string;
  path: string;
  /** What to look at when it covers everything else. */
  part?: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
}

/** Everything about working together, for the checks that go through all pages. */
export const togetherPlaces = (): Place[] => [
  {
    name: "a chat in which one checks the others",
    path: "/chat/crew",
    before(core) {
      crew(core);
      onSchedule(core);
    },
    act: (page) => page.getByRole("button", { name: word(/^Codex вернул на доработку/, /^Codex sent it back/) }).click(),
  },
  {
    name: "a new chat with parts and a check",
    path: "/new?project=gorynych",
    act: async (page) => {
      await setUp(page, word("Codex Основная", "Codex Main"));
      await choose(page, word("Роль: Codex Основная", "Role: Codex Main"), word("Проверяющий", "Reviewer"));
      await choose(page, word("Кто проверяет", "Who reviews"), word("Codex Основная", "Codex Main"));
    },
  },
  {
    name: "the settings of a chat with a check",
    path: "/chat/crew?open=settings",
    act: (page) => expect(page.getByRole("switch", { name: word(/^Проверять остальных/, /^Review the others/) })).toBeChecked(),
  },
  {
    name: "writing a part",
    path: "/settings/roles",
    act: (page) => page.getByRole("list", { name: word("Роли", "Roles") }).getByRole("button", { name: word(/^Проверяющий/, /^Reviewer/) }).click(),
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
    act: (page) => page.getByRole("button", { name: word(/^Повторяется/, /^Repeated/) }).click(),
  },
  {
    name: "what stands over the projects",
    path: "/chats",
    before: (core) => void (core.state.settings.pinnedChats = ["cases"]),
    act: async (page) => {
      await expect(page.getByRole("heading", { name: word("Закреплённые", "Pinned") }).first()).toBeVisible();
      await expect(page.getByRole("heading", { name: word(/^По расписанию/, /^Scheduled/) }).first()).toBeVisible();
    },
  },
  {
    name: "an own rhythm of the clock",
    path: "/chat/video",
    act: async (page, core) => {
      core.state.repeats[1]!.on = true;
      core.push({ type: "repeats", repeats: core.state.repeats });
      await page.getByRole("button", { name: word(/^Повторяется/, /^Repeated/) }).click();
      await page.getByRole("radio", { name: word("Своё", "Other") }).check();
    },
  },
  {
    // Not the chat of the other places: whoever walks through all of them has left somebody at work there.
    name: "what the person often says",
    path: "/chat/crew",
    before: (core) => void (core.replies.learned = someReplies()),
    act: (page) => expect(nextWords(page)).toBeVisible(),
  },
  {
    name: "where a reply comes from",
    path: "/chat/crew",
    part: "[role=menu]",
    act: (page) => askWhy(page, word("Запушь", "Push it")),
  },
  { name: "a new chat with what one often begins with", path: "/new?project=gorynych", act: (page) => expect(nextWords(page)).toBeVisible() },
  { name: "the settings of parts", path: "/settings/roles" },
  {
    name: "the settings of skills",
    path: "/settings/skills",
    act: (page) => expect(page.getByRole("region", { name: word("Скиллы и команды", "Skills and commands") })).toBeVisible(),
  },
  {
    name: "the settings of phrases that were learned",
    path: "/settings/replies",
    act: (page) => expect(page.getByRole("button", { name: word("Забыть всё", "Forget everything") })).toBeVisible(),
  },
];
