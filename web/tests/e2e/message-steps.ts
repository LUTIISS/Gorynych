import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";
import { lanes, messages } from "./steps.ts";

/** What the page has copied last, by its kind. It is caught inside the page: nobody touches the clipboard of this Mac. */
export async function catchCopies(page: Page): Promise<() => Promise<Record<string, string>>> {
  await page.addInitScript(() => {
    const copies: Record<string, string>[] = [];
    class Item {
      readonly kinds: Record<string, Blob>;
      constructor(kinds: Record<string, Blob>) {
        this.kinds = kinds;
      }
    }
    const clipboard = {
      writeText: async (words: string) => void copies.push({ "text/plain": words }),
      write: async ([item]: Item[]) => {
        const all = Object.entries(item!.kinds).map(async ([kind, blob]) => [kind, await (await blob).text()] as const);
        copies.push(Object.fromEntries(await Promise.all(all)));
      },
    };
    Object.assign(window, { copies, ClipboardItem: Item });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
  });
  return async () => {
    await expect.poll(() => page.evaluate(() => (window as unknown as { copies: unknown[] }).copies.length)).toBeGreaterThan(0);
    return page.evaluate(() => (window as unknown as { copies: Record<string, string>[] }).copies.at(-1)!);
  };
}

/** Everything that can be done with one's own message. */
export async function openActs(page: Page, message = messages(page).last()) {
  await message.hover();
  await message.getByRole("button", { name: word("Действия с сообщением", "Actions: your message") }).click();
  await expect(page.getByRole("menu")).toBeVisible();
}

/** The same for an answer. */
export async function openAnswerActs(page: Page, name: string, lane = lanes(page, name).last()) {
  await lane.hover();
  await lane.getByRole("button", { name: word(`Действия с ответом: ${name}`, `Actions: answer from ${name}`) }).click();
  await expect(page.getByRole("menu")).toBeVisible();
}

export const act = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });

/** The message becomes a field: with the mouse from its corner, with a finger from its menu. */
export async function change(page: Page, message = messages(page).last()) {
  const button = message.getByRole("button", { name: word("Изменить сообщение", "Edit your message") });
  await message.hover();
  if (await button.isVisible()) return button.click();
  await openActs(page, message);
  await act(page, word("Изменить", "Edit")).click();
}

export const changeField = (page: Page) => page.getByRole("textbox", { name: word("Новый текст сообщения", "New text of the message") });

/** It says what will happen, and that is another word while somebody is at work or files go back. */
export const sendChange = (page: Page) => page.locator("form[data-changing] [type=submit]");

/** Between the versions of something. */
export const arrows = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
