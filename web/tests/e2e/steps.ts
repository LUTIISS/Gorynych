import type { Locator, Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";

export const messageBox = (page: Page) => page.getByRole("textbox", { name: word("Сообщение", "Message") });
export const sendButton = (page: Page) => page.getByRole("button", { name: word("Отправить", "Send"), exact: true });

export async function send(page: Page, words: string) {
  await messageBox(page).fill(words);
  await sendButton(page).click();
}

/** The person's own messages, from the oldest to the newest. */
export const messages = (page: Page) => page.getByRole("article", { name: word("Твоё сообщение", "Your message") });

/** Everything one member has said, message by message. */
export const lanes = (page: Page, name: string) => page.getByRole("article", { name: word(`Ответ: ${name}`, `Answer: ${name}`), exact: true });

export async function choose(page: Page, name: string, option: string) {
  await page.getByRole("combobox", { name, exact: true }).click();
  // The name of an option goes on with what it is about.
  await page.getByRole("option", { name: new RegExp(`^${option}`) }).click();
}

/** In a new chat, what is set for one member lies behind a press. */
export const setUp = (page: Page, name: string) => page.getByRole("button", { name: word(`Настроить: ${name}`, `Set up: ${name}`) }).click();

/** Opens what can be called. */
export async function slash(page: Page, letters = "") {
  await messageBox(page).click();
  await page.keyboard.type(`/${letters}`);
  await expect(page.getByRole("option").first()).toBeVisible();
}

/** The part of a chat that scrolls. */
export const thread = (page: Page) => page.locator(".unanchored");

/**
 * The key of shortcuts, as the page sees it: Command on anything from Apple, Control elsewhere. The machine of the test
 * does not count, on GitHub an iPhone is pretended on Linux.
 */
export const commandKey = (page: Page) =>
  page.evaluate(() => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? "Meta" : "Control"));

export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box, `${locator} is on the page`).not.toBeNull();
  return box!;
}

/** Distance from the end of the chat. */
export const leftBelow = (page: Page) =>
  thread(page).evaluate((view) => Math.round(view.scrollHeight - view.clientHeight - view.scrollTop));
