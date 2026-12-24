import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromTerminal } from "../mock/from-terminal.ts";
import { word } from "../mock/language.ts";
import { busy } from "../mock/world.ts";
import { expect } from "./setup.ts";

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  only?: "phone" | "desktop";
  act?(page: Page, core: MockCore): Promise<void>;
}

const line = (page: Page, title: string) => page.getByRole("main").locator("[data-session]").filter({ hasText: title });
const press = (page: Page, title: string) => line(page, title).getByRole("button").first().click();

/** Conversations from a terminal: among the chats, on their page, and who goes on with them. For the camera. */
export const sessionScenes: Scene[] = [
  { name: "terminals", path: "/chat/safari", only: "desktop", before: fromTerminal },
  { name: "terminals-chats", path: "/chats", before: fromTerminal },
  {
    name: "terminals-folded",
    path: "/chats",
    before(core) {
      busy(core);
      fromTerminal(core);
      core.state.settings.folded = ["gorynych", "video-editor", word("Блог", "Blog")];
    },
  },
  { name: "sessions", path: "/sessions", before: fromTerminal, act: (page) => expect(line(page, word("Письмо", "Email about"))).toBeVisible() },
  {
    name: "sessions-asking",
    path: "/new",
    before: fromTerminal,
    act: async (page, core) => {
      core.hold("GET /api/sessions");
      await page.getByRole("main").getByRole("link", { name: word("Из терминала", "From the terminal") }).click();
      await expect(page.getByText(word("Спрашиваю программы", "Asking the programs"))).toBeVisible();
    },
  },
  {
    name: "sessions-opening",
    path: "/sessions?program=codex",
    before(core) {
      fromTerminal(core);
      core.hold("POST /api/sessions/open");
    },
    act: (page) => press(page, word("Письмо", "Email about")),
  },
  {
    name: "sessions-trouble",
    path: "/sessions?project=gorynych",
    before(core) {
      fromTerminal(core);
      core.terminals.set("tokens", { isHomeless: true });
      core.terminals.problems = [{ provider: "codex", accountId: "codex/own", problem: word("Программа не отвечает", "The program is not responding") }];
    },
    act: async (page) => {
      await press(page, word("Переименовать токены", "Rename the theme"));
      await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "sessions-here",
    path: "/sessions?project=gorynych",
    before: fromTerminal,
    act: async (page) => {
      await press(page, word("Переименовать токены", "Rename the theme"));
      await page.waitForURL(/\/chat\//);
      await page.goBack();
      await line(page, word("Переименовать токены", "Rename the theme")).hover();
      await line(page, word("Переименовать токены", "Rename the theme")).getByRole("button", { name: word(/^Действия/, /^Actions/) }).click();
      await expect(page.getByRole("menu")).toBeVisible();
    },
  },
  { name: "sessions-none", path: "/sessions" },
  {
    name: "session-question",
    path: "/sessions",
    before: fromTerminal,
    act: async (page) => {
      await press(page, word("Разобрать отзывы", "Go through this week’s"));
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  {
    name: "session-question-others",
    path: "/sessions",
    before: fromTerminal,
    act: async (page) => {
      await press(page, word("Разобрать отзывы", "Go through this week’s"));
      await page.getByRole("checkbox", { name: word("Codex Основная", "Codex Main") }).check();
      await page.getByRole("checkbox", { name: word("Claude Работа", "Claude Work") }).check();
    },
  },
  {
    name: "session-command",
    path: "/chats",
    act: async (page) => {
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
        document.execCommand = () => false;
      });
      const row = page.getByRole("main").locator("[data-chat]").filter({ hasText: word("Подложка", "Tab highlight") });
      await row.hover();
      await row.getByRole("button", { name: word(/^Действия/, /^Actions/) }).click();
      await page.getByRole("menuitem", { name: word("Продолжить в терминале: Claude", "Continue in the terminal: Claude") }).click();
      await expect(page.getByRole("dialog", { name: word("Продолжить в терминале", "Continue in the terminal") })).toBeVisible();
    },
  },
];
