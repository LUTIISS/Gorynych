import type { Locator, Page } from "@playwright/test";

/** Beside a chat on a wide screen, and a screen of its own on a phone. */
export const overview = (page: Page) =>
  page.getByRole("complementary", { name: "Сводка", exact: true }).or(page.getByRole("dialog", { name: "Сводка", exact: true }));

export const overviewButton = (page: Page) => page.getByRole("button", { name: /^(Показать|Скрыть) сводку$/ }).first();

export async function openOverview(page: Page): Promise<Locator> {
  await page.getByRole("main").getByRole("button", { name: "Показать сводку" }).click();
  // Where it slides in, it is not yet where it belongs.
  await overview(page).evaluate((one) => Promise.all(one.getAnimations().map(({ finished }) => finished)));
  return overview(page);
}

/** Opens it unless it stands there already: beside a chat it stays as it was left. */
export async function seeOverview(page: Page) {
  const button = page.getByRole("main").getByRole("button", { name: /^(Показать|Скрыть) сводку$/ });
  if ((await button.getAttribute("aria-expanded")) === "false") await openOverview(page);
}

export const block = (page: Page, name: string) => overview(page).getByRole("region", { name, exact: true });

/** The lines of a list one works with. */
export const linesOf = (page: Page, name: string) => block(page, name).getByRole("listitem");

/** The words of a line. A press on them begins to correct it. */
export const wordsOf = (line: Locator) => line.locator("[data-words]");

export async function addLine(page: Page, name: "Что дальше" | "Не забыть", words: string) {
  const field = block(page, name).getByRole("textbox", { name: name === "Что дальше" ? "Что ещё сделать" : "О чём не забыть" });
  await field.fill(words);
  await field.press("Enter");
}
