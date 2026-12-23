import type { Locator, Page } from "@playwright/test";
import { expect } from "./setup.ts";

export const messageBox = (page: Page) => page.getByRole("textbox", { name: "Сообщение" });
export const sendButton = (page: Page) => page.getByRole("button", { name: "Отправить", exact: true });

export async function send(page: Page, words: string) {
  await messageBox(page).fill(words);
  await sendButton(page).click();
}

/** The person's own messages, from the oldest to the newest. */
export const messages = (page: Page) => page.getByRole("article", { name: "Твоё сообщение" });

/** Everything one member has said, message by message. */
export const lanes = (page: Page, name: string) => page.getByRole("article", { name: `Ответ: ${name}`, exact: true });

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
