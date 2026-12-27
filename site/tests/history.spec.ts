import { expect, type Page, test } from "@playwright/test";
import { texts } from "../src/text.ts";
import { complaints } from "./steps.ts";

// The commits of a project with their branches: a press opens what one of them has changed.

const { news } = texts.ru;
const [title] = news.items.history as [string];
const item = (page: Page) => page.locator("[data-news=history]");
const room = (page: Page) => item(page).locator(".room");
const commits = (page: Page) => room(page).locator("[data-part=commit]");
const commit = (page: Page, name: string) => room(page).getByRole("button", { name, exact: true });
/** What has opened. It is named by the files in it. */
const details = (page: Page) => room(page).getByRole("region");
const list = (page: Page) => room(page).locator("[data-part=list]");

async function come(page: Page) {
  await page.goto("/");
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator(".wardrobe")).toBeVisible();
  const own = item(page).getByRole("button", { name: title });
  if (await own.count()) await own.click();
  await item(page).locator(".pane").scrollIntoViewIfNeeded();
  await expect(commit(page, "Кнопка оплаты под большим пальцем")).toBeVisible();
}

test("a press on a commit opens what it has changed, the next one opens another, and a second press closes it", async ({ page }) => {
  const all = complaints(page);
  await come(page);
  await expect(details(page)).toHaveCount(0);
  await expect(room(page)).toContainText("Ещё не в коммитах: 2 файла");
  await commit(page, "Кнопка оплаты под большим пальцем").click();
  await expect(commit(page, "Кнопка оплаты под большим пальцем")).toHaveAttribute("aria-expanded", "true");
  await expect(details(page)).toHaveAccessibleName("src/pay.css +2 −1");
  await expect(details(page)).toContainText("До неё тянулись через весь экран.");
  await expect(details(page).locator("ins")).toHaveText([/position: sticky;/, /bottom: 0;/]);
  await commit(page, "Корзина гостя хранится 30 дней").click();
  await expect(details(page)).toHaveAccessibleName("src/session.ts +1 −1");
  await expect(commit(page, "Кнопка оплаты под большим пальцем")).toHaveAttribute("aria-expanded", "false");
  await commit(page, "Корзина гостя хранится 30 дней").click();
  await expect(details(page)).toHaveCount(0);
  expect(all).toEqual([]);
});

test("every commit has its own, and one of them was made by nobody of the agents", async ({ page }) => {
  await come(page);
  const own = {
    "Проверка: закрыть вкладку и вернуться": "tests/cart.spec.ts +6",
    "Сумма видна до последнего шага": "src/pay.tsx +1 −1",
    "Корзина больше не теряет товары": "src/cart.ts +2 −1",
    "Merge branch 'size-filter'": "src/filter.tsx +64 −3, src/catalog.tsx +11 −8",
    "Письмо о заказе без слова «уважаемый»": "emails/order.md +1 −1",
    "Ручка у кружки снова справа": "src/mug.svg +1 −1",
    "Версия 1.4": "package.json +1 −1",
    "Начало": "README.md +1",
  };
  expect(await commits(page).count()).toBe(15);
  for (const [name, files] of Object.entries(own)) {
    // Some lie below the edge of the window, where only the keyboard comes.
    await commit(page, name).evaluate((one: HTMLElement) => one.click());
    await expect(details(page)).toHaveAccessibleName(files);
  }
  await expect(room(page).getByRole("listitem").filter({ hasText: "Ручка у кружки снова справа" })).toContainText("Маша");
});

test("what opens at the lower edge comes into sight with its commit, and the list goes back when it is closed", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await come(page);
  // Where all of it can be seen already nothing moves.
  if (!isMobile) {
    await commits(page).first().click();
    await expect(details(page)).toBeVisible();
    expect(await list(page).evaluate((one) => one.scrollTop)).toBe(0);
    await commits(page).first().click();
  }
  const last = await commits(page).evaluateAll((all) => {
    const { bottom } = all[0]!.closest("[data-part=list]")!.getBoundingClientRect();
    return all.findLastIndex((one) => one.parentElement!.getBoundingClientRect().bottom <= bottom);
  });
  expect(last).toBeGreaterThan(1);
  await commits(page).nth(last).click();
  const [frame, row, opened] = (await Promise.all([list(page).boundingBox(), commits(page).nth(last).boundingBox(), details(page).boundingBox()])) as [Box, Box, Box];
  expect(row.y).toBeGreaterThanOrEqual(frame.y - 1);
  expect(Math.round(opened.y + opened.height)).toBeLessThanOrEqual(Math.round(frame.y + frame.height) + 1);
  expect(await list(page).evaluate((one) => one.scrollTop)).toBeGreaterThan(0);
  await commits(page).nth(last).click();
  expect(await list(page).evaluate((one) => one.scrollTop)).toBe(0);
});
interface Box {
  y: number;
  height: number;
}

test("the arrows lead from one commit to the next, and a key opens it", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has no keys");
  await come(page);
  await commits(page).first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(commit(page, "Корзина гостя хранится 30 дней")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(details(page)).toHaveAccessibleName("src/session.ts +1 −1");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(commits(page).first()).toBeFocused();
  // Of what has opened there is nothing to press, only to read.
  await expect(details(page).getByRole("button")).toHaveCount(0);
});

test("whoever comes back to the window finds everything closed", async ({ page, isMobile }) => {
  test.skip(isMobile, "on a phone the windows lie beside each other");
  await come(page);
  await commit(page, "Корзина гостя хранится 30 дней").click();
  await page.locator("[data-news=mind] h3 button").click();
  await item(page).getByRole("button", { name: title }).click();
  await expect(commit(page, "Корзина гостя хранится 30 дней")).toHaveAttribute("aria-expanded", "false");
  await expect(details(page)).toHaveCount(0);
});

test("the lines of the branches go on beside whatever is open", async ({ page }) => {
  await come(page);
  await commit(page, "Кнопка оплаты под большим пальцем").click();
  await expect(details(page)).toBeVisible();
  const gap = await details(page).evaluate((one) => {
    const row = one.closest("li")!;
    const lines = [...row.querySelectorAll("line")].map((line) => line.getBoundingClientRect().bottom);
    return row.getBoundingClientRect().bottom - Math.max(...lines);
  });
  expect(Math.abs(gap)).toBeLessThan(1);
});
