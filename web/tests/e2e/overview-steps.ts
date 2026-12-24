import type { Locator, Page } from "@playwright/test";
import { word } from "../mock/language.ts";

/** Beside a chat on a wide screen, and a screen of its own on a phone. */
export const overview = (page: Page) =>
  page.getByRole("complementary", { name: word("Сводка", "Overview"), exact: true }).or(page.getByRole("dialog", { name: word("Сводка", "Overview"), exact: true }));

export const overviewButton = (page: Page) => page.getByRole("button", { name: word(/^(Показать|Скрыть) сводку$/, /^(Show|Hide) the overview$/) }).first();

export async function openOverview(page: Page): Promise<Locator> {
  await page.getByRole("main").getByRole("button", { name: word("Показать сводку", "Show the overview") }).click();
  // Where it slides in, it is not yet where it belongs.
  await overview(page).evaluate((one) => Promise.all(one.getAnimations().map(({ finished }) => finished)));
  return overview(page);
}

/** Opens it unless it stands there already: beside a chat it stays as it was left. */
export async function seeOverview(page: Page) {
  const button = page.getByRole("main").getByRole("button", { name: word(/^(Показать|Скрыть) сводку$/, /^(Show|Hide) the overview$/) });
  if ((await button.getAttribute("aria-expanded")) === "false") await openOverview(page);
}

/** The tests call them by their Russian names. */
const blocks: Record<string, string> = {
  "За последнее время": "Lately",
  План: "Plan",
  "Что дальше": "What is next",
  "Не забыть": "Do not forget",
  Задачи: "Tasks",
  "Рабочие копии": "Working copies",
  "Созвоны и заметки": "Calls and notes",
};
export const block = (page: Page, name: string) =>
  overview(page).getByRole("region", { name: word(name, blocks[name] ?? name), exact: true });

/** The lines of a list one works with. */
export const linesOf = (page: Page, name: string) => block(page, name).getByRole("listitem");

/** The words of a line. A press on them begins to correct it. */
export const wordsOf = (line: Locator) => line.locator("[data-words]");

export async function addLine(page: Page, name: "Что дальше" | "Не забыть", words: string) {
  const [next, remember] = [word("Что ещё сделать", "What else to do"), word("О чём не забыть", "What not to forget")];
  const field = block(page, name).getByRole("textbox", { name: name === "Что дальше" ? next : remember });
  await field.fill(words);
  await field.press("Enter");
}
