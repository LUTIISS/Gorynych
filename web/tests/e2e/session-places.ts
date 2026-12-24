import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromTerminal } from "../mock/from-terminal.ts";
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

const lines = (page: Page) => page.getByRole("main").locator("[data-session]");
const longWord = "Перепроверить_выгрузку_отчёта_с_очень_длинным_именем_без_единого_пробела_в_нём";

/** Conversations from a terminal, for the checks that go through all pages. */
export const sessionPlaces: Place[] = [
  { name: "conversations before there are any", path: "/sessions" },
  {
    name: "chats and open terminals",
    path: "/chats",
    before(core) {
      fromTerminal(core);
      core.terminals.set("menu", { title: longWord, folder: `/Users/me/${longWord}` });
      core.terminals.set("logs", { title: longWord, folder: `/Users/me/${longWord}` });
      core.terminals.problems = [
        { provider: "antigravity", accountId: "antigravity/own", problem: `Программа не отвечает: ${longWord}` },
      ];
    },
  },
  {
    name: "conversations from a terminal",
    path: "/sessions",
    act: async (page, core) => {
      await expect(lines(page)).toHaveCount(10);
      core.failures.push({ request: "POST /api/sessions/open", how: "refuse", problem: `Папки ${longWord} больше нет` });
      await lines(page).filter({ hasText: "Цвет ссылок" }).getByRole("button").first().click();
      await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "what can be done with a conversation",
    path: "/sessions?project=gorynych",
    part: "[role=menu]",
    act: async (page) => {
      await lines(page).first().hover();
      await lines(page).first().getByRole("button", { name: /^Действия/ }).click();
    },
  },
  { name: "no conversation found", path: "/sessions?q=ракета&program=codex" },
  {
    name: "who goes on with a conversation",
    path: "/sessions",
    act: async (page) => {
      await lines(page).filter({ hasText: "Разобрать отзывы" }).getByRole("button").first().click();
      await page.getByRole("checkbox", { name: "Codex Основная" }).check();
    },
  },
  {
    name: "a command that the clipboard has not taken",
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
