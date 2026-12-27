import type { Locator, Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";

export const messageBox = (page: Page) => page.getByRole("textbox", { name: word("Сообщение", "Message") });
export const sendButton = (page: Page) => page.getByRole("button", { name: word("Отправить", "Send"), exact: true });

export async function send(page: Page, words: string) {
  await messageBox(page).fill(words);
  await sendButton(page).click();
}

/** On a phone one button stops everybody who is at work, and of several it asks whom. */
export const stopSome = (page: Page) => page.getByRole("button", { name: word("Остановить", "Stop"), exact: true });

export async function stop(page: Page, name: string) {
  const own = page.getByRole("button", { name: word(`Остановить: ${name}`, `Stop: ${name}`), exact: true });
  await expect(own.or(stopSome(page))).toBeVisible();
  if (await own.isVisible()) return own.click();
  await stopSome(page).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

/** The person's own messages, from the oldest to the newest. */
export const messages = (page: Page) => page.getByRole("article", { name: word("Твоё сообщение", "Your message") });

/** What could be said next, over the empty field. */
export const nextWords = (page: Page) => page.getByRole("group", { name: word("Что сказать дальше", "What to say next") });

/** One of them, as it is written there. */
export const reply = (page: Page, name: string) => nextWords(page).getByRole("button", { name, exact: true });

/** Where it comes from, and what can be done with it. A finger holds it, and a mouse can do that with the other button. */
export async function askWhy(page: Page, name: string) {
  await reply(page, name).click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
}

/** Everything one member has said, message by message. */
export const lanes = (page: Page, name: string) => page.getByRole("article", { name: word(`Ответ: ${name}`, `Answer: ${name}`), exact: true });

export async function choose(page: Page, name: string, option: string) {
  await page.getByRole("combobox", { name, exact: true }).click();
  // The name of an option goes on with what it is about.
  await page.getByRole("option", { name: new RegExp(`^${option}`) }).click();
}

/** The model of one member, where several of them are set up. */
export async function chooseModel(page: Page, name: string, model: string) {
  await page.getByRole("button", { name: new RegExp(`^${word("Модель и сколько думать", "Model and effort")}: ${name}:`) }).click();
  const panel = page.getByRole("dialog", { name: word("Модель и сколько думать", "Model and effort") });
  await panel.getByRole("radio", { name: new RegExp(`^${model.replaceAll(".", "\\.")}`) }).click();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
}

/** Opens all that a list can be narrowed by: a menu, or a sheet on a phone. */
export const openFilters = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: word("Фильтры", "Filters"), exact: true }).click();

/** What can be chosen there, by its whole name. */
export const filterOption = (page: Page, option: string) =>
  page.locator("[role=menu] [role^=menuitem], [role=dialog] [role=group] button").filter({ hasText: new RegExp(`^${option}$`) });

/** Chooses one of it, or takes it back when it is chosen already. */
export async function filter(page: Page, option: string) {
  await openFilters(page);
  await filterOption(page, option).click();
  await expect(filterOption(page, option)).toHaveCount(0);
}

/** What a list is narrowed by stands beside the field, and a press takes it away. */
export const chips = (page: Page) => page.getByRole("main").getByRole("list", { name: word("Выбрано", "Filtered by") }).getByRole("listitem");
export const chip = (page: Page, name: string) =>
  page.getByRole("main").getByRole("button", { name: word(`Убрать: ${name}`, `Remove: ${name}`), exact: true });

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

/** Noon of a day where the page lives, whatever zone that is (playwright.config.ts), or so many minutes later. */
export const noonOf = (page: Page, day: string, later = 0): Promise<number> =>
  page.evaluate(([day, later]) => new Date(`${day}T12:00:00`).getTime() + later * 60_000, [day, later] as const);

export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box, `${locator} is on the page`).not.toBeNull();
  return box!;
}

/** Distance from the end of the chat. */
export const leftBelow = (page: Page) =>
  thread(page).evaluate((view) => Math.round(view.scrollHeight - view.clientHeight - view.scrollTop));

/** Neither covers the other. */
export const isApart = async (a: Locator, b: Locator) => {
  const [one, other] = [await boxOf(a), await boxOf(b)];
  return one.x + one.width <= other.x + 0.5 || other.x + other.width <= one.x + 0.5 || one.y + one.height <= other.y + 0.5 || other.y + other.height <= one.y + 0.5;
};
