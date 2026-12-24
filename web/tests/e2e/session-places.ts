import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromTerminal } from "../mock/from-terminal.ts";
import { word } from "../mock/language.ts";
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
const longWord = () =>
  word(
    "Перепроверить_выгрузку_отчёта_с_очень_длинным_именем_без_единого_пробела_в_нём",
    "Check_the_export_of_the_report_with_a_very_long_name_and_not_a_single_space_in_it",
  );

/** Conversations from a terminal, for the checks that go through all pages. */
export const sessionPlaces = (): Place[] => [
  { name: "conversations before there are any", path: "/sessions" },
  {
    name: "chats and open terminals",
    path: "/chats",
    before(core) {
      fromTerminal(core);
      core.terminals.set("menu", { title: longWord(), folder: `/Users/me/${longWord()}` });
      core.terminals.set("logs", { title: longWord(), folder: `/Users/me/${longWord()}` });
      core.terminals.problems = [
        { provider: "antigravity", accountId: "antigravity/own", problem: `${word("Программа не отвечает", "The program is not responding")}: ${longWord()}` },
      ];
    },
  },
  {
    name: "conversations from a terminal",
    path: "/sessions",
    act: async (page, core) => {
      await expect(lines(page)).toHaveCount(10);
      core.failures.push({ request: "POST /api/sessions/open", how: "refuse", problem: word(`Папки ${longWord()} больше нет`, `The folder ${longWord()} is gone`) });
      await lines(page).filter({ hasText: word("Цвет ссылок", "Link color") }).getByRole("button").first().click();
      await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "what can be done with a conversation",
    path: "/sessions?project=gorynych",
    part: "[role=menu]",
    act: async (page) => {
      await lines(page).first().hover();
      await lines(page).first().getByRole("button", { name: word(/^Действия/, /^Actions/) }).click();
    },
  },
  { name: "no conversation found", path: `/sessions?q=${word("ракета", "rocket")}&program=codex` },
  {
    name: "who goes on with a conversation",
    path: "/sessions",
    act: async (page) => {
      await lines(page).filter({ hasText: word("Разобрать отзывы", "Go through this week’s") }).getByRole("button").first().click();
      await page.getByRole("checkbox", { name: word("Codex Основная", "Codex Main") }).check();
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
      const row = page.getByRole("main").locator("[data-chat]").filter({ hasText: word("Подложка", "Tab highlight") });
      await row.hover();
      await row.getByRole("button", { name: word(/^Действия/, /^Actions/) }).click();
      await page.getByRole("menuitem", { name: word("Продолжить в терминале: Claude", "Continue in the terminal: Claude") }).click();
      await expect(page.getByRole("dialog", { name: word("Продолжить в терминале", "Continue in the terminal") })).toBeVisible();
    },
  },
];
