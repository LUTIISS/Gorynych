import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromTerminal } from "../mock/from-terminal.ts";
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
      core.state.settings.folded = ["gorynych", "video-editor", "Блог"];
    },
  },
  { name: "sessions", path: "/sessions", before: fromTerminal, act: (page) => expect(line(page, "Письмо")).toBeVisible() },
  {
    name: "sessions-asking",
    path: "/new",
    before: fromTerminal,
    act: async (page, core) => {
      core.hold("GET /api/sessions");
      await page.getByRole("main").getByRole("link", { name: "Из терминала" }).click();
      await expect(page.getByText("Спрашиваю программы")).toBeVisible();
    },
  },
  {
    name: "sessions-opening",
    path: "/sessions?program=codex",
    before(core) {
      fromTerminal(core);
      core.hold("POST /api/sessions/open");
    },
    act: (page) => press(page, "Письмо"),
  },
  {
    name: "sessions-trouble",
    path: "/sessions?project=gorynych",
    before(core) {
      fromTerminal(core);
      core.terminals.set("tokens", { isHomeless: true });
      core.terminals.problems = [{ provider: "codex", accountId: "codex/own", problem: "Программа не отвечает" }];
    },
    act: async (page) => {
      await press(page, "Переименовать токены");
      await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "sessions-here",
    path: "/sessions?project=gorynych",
    before: fromTerminal,
    act: async (page) => {
      await press(page, "Переименовать токены");
      await page.waitForURL(/\/chat\//);
      await page.goBack();
      await line(page, "Переименовать токены").hover();
      await line(page, "Переименовать токены").getByRole("button", { name: /^Действия/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
    },
  },
  { name: "sessions-none", path: "/sessions" },
  {
    name: "session-question",
    path: "/sessions",
    before: fromTerminal,
    act: async (page) => {
      await press(page, "Разобрать отзывы");
      await expect(page.getByRole("dialog")).toBeVisible();
    },
  },
  {
    name: "session-question-others",
    path: "/sessions",
    before: fromTerminal,
    act: async (page) => {
      await press(page, "Разобрать отзывы");
      await page.getByRole("checkbox", { name: "Codex Основная" }).check();
      await page.getByRole("checkbox", { name: "Claude Работа" }).check();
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
      const row = page.getByRole("main").locator("[data-chat]").filter({ hasText: "Подложка" });
      await row.hover();
      await row.getByRole("button", { name: /^Действия/ }).click();
      await page.getByRole("menuitem", { name: "Продолжить в терминале: Claude" }).click();
      await expect(page.getByRole("dialog", { name: "Продолжить в терминале" })).toBeVisible();
    },
  },
];
