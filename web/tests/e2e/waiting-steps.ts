import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";
import { send } from "./steps.ts";

/** Over the field, with everything that waits until somebody is free. */
export const card = (page: Page) => page.getByRole("region", { name: word("Очередь", "Queue") });
export const rows = (page: Page) => card(page).getByRole("listitem");
/** What is said in one of them. A press on it opens it. */
export const row = (page: Page, words: string) => card(page).getByRole("button", { name: words, exact: true });
export const words = (page: Page) => card(page).locator("[data-words]").allInnerTexts();
export const editor = (page: Page) => card(page).getByRole("textbox", { name: word("Правка сообщения в очереди", "Edit the message in the queue") });

/** Sends them while somebody works, and sees that the Mac has each of them. Before that nothing can be done with it. */
export async function wait(page: Page, ...all: string[]) {
  for (const one of all) {
    await send(page, one);
    await arrived(page, one);
  }
}

export const arrived = (page: Page, words: string) =>
  expect(card(page).locator("[data-waiting]").getByText(words, { exact: true })).toBeVisible();

/** Beside every message, on a phone too. */
export const sayNow = (page: Page, words: string) =>
  card(page).getByRole("button", { name: word(`Сейчас: ${words}`, `Now: ${words}`), exact: true });

/** Chooses something in the menu of a row. */
export async function rowMenu(page: Page, words: string, action: string) {
  await card(page).getByRole("button", { name: word(`Действия: ${words}`, `Actions: ${words}`), exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

/** Beside the message, or in its menu where there is no room for that. */
export async function remove(page: Page, words: string) {
  const beside = card(page).getByRole("button", { name: word(`Убрать: ${words}`, `Remove: ${words}`), exact: true });
  if (await beside.isVisible()) await beside.click();
  else await rowMenu(page, words, word("Убрать", "Remove"));
}
