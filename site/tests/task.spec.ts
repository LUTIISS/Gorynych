import { expect, type Page, test } from "@playwright/test";
import { texts } from "../src/text.ts";
import { complaints } from "./steps.ts";

// A task of GitHub on its way into a new chat: the list, the form that it fills in, and the chat.

const { news, desk } = texts.ru;
const [title] = news.items.task as [string];
const item = (page: Page) => page.locator("[data-news=task]");
const room = (page: Page) => item(page).locator(".room");
/** One of the list. */
const task = (page: Page, name: string) => room(page).getByRole("option", { name });
/** The one that was chosen, in its field. */
const field = (page: Page, number: number) => room(page).getByRole("button", { name: `Задача: #${number}` });
const start = (page: Page) => room(page).getByRole("button", { name: "Начать чат" });
const back = (page: Page) => room(page).getByRole("button", { name: desk.again, exact: true });
const branch = (page: Page) => room(page).locator("input[value]").evaluateAll((all) => all.map((one) => (one as HTMLInputElement).value));

async function come(page: Page, isMobile: boolean) {
  await page.goto("/");
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator(".wardrobe")).toBeVisible();
  if (!isMobile) await item(page).getByRole("button", { name: title }).click();
  await item(page).locator(".pane").scrollIntoViewIfNeeded();
  await expect(task(page, "Тёмная тема")).toBeVisible();
}

test("any of the tasks brings its project, a copy with a branch and the first words, and the chat begins with them", async ({ page, isMobile }) => {
  const all = complaints(page);
  await come(page, isMobile);
  await expect(room(page)).toContainText("На мне");
  await expect(room(page)).toContainText("Ещё в проекте Магазин");
  for (const [name, number, own] of [
    ["Возврат денег без звонка", 41, "41-vozvrat-deneg-bez-zvonka"],
    ["Тёмная тема", 38, "38-temnaya-tema"],
    ["Кружка недели меняется по понедельникам", 52, "52-kruzhka-nedeli-menyaetsya-po"],
  ] as const) {
    await task(page, name).click();
    await expect(field(page, number)).toContainText(name);
    expect(await branch(page)).toContain(own);
    await expect(room(page)).toContainText("Новая копия");
    await expect(room(page)).toContainText(`Возьми задачу #${number}: ${name}`);
    await start(page).click();
    await expect(room(page)).toContainText(`Магазин, копия ${own}`);
    await expect(room(page)).toContainText("Думает");
    // No mark stands where the words of a task belong.
    await expect(room(page)).not.toContainText("%");
    await back(page).click();
    await expect(task(page, "Тёмная тема")).toBeVisible();
  }
  expect(new URL(page.url()).search, "the form of the app sends nothing").toBe("");
  expect(all).toEqual([]);
});

test("the field leads back to the list, and a pull request keeps its own sign", async ({ page, isMobile }) => {
  await come(page, isMobile);
  const sign = (of: ReturnType<typeof task>) => of.locator("svg").first().innerHTML();
  const [issue, pull] = [await sign(task(page, "Тёмная тема")), await sign(task(page, "Фильтр по размеру"))];
  expect(pull).not.toBe(issue);
  await task(page, "Фильтр по размеру").click();
  expect(await sign(field(page, 47))).toBe(pull);
  await field(page, 47).click();
  await task(page, "Тёмная тема").click();
  expect(await sign(field(page, 38))).toBe(issue);
});

test("the keyboard goes along the list with its arrows, to the button, into the chat and back to the list", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has no keys");
  await come(page, isMobile);
  await task(page, "Возврат денег без звонка").focus();
  await page.keyboard.press("ArrowUp");
  await expect(task(page, "Возврат денег без звонка")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(task(page, "Тёмная тема")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(start(page)).toBeFocused();
  await expect(room(page).getByRole("status")).toHaveText("Тёмная тема, 38-temnaya-tema");
  await page.keyboard.press("Enter");
  await expect(back(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(task(page, "Возврат денег без звонка")).toBeFocused();
});

test("whoever comes back to the window finds the list, and only what can be pressed is there for those who listen", async ({ page, isMobile }) => {
  await come(page, isMobile);
  const expectList = async () => {
    await expect(room(page).getByRole("listbox", { name: "Выбрать из GitHub" }).getByRole("option")).toHaveCount(6);
    await expect(room(page).getByRole("button")).toHaveCount(0);
  };
  await expectList();
  await task(page, "Тёмная тема").click();
  await expect(room(page).getByRole("button")).toHaveCount(2);
  if (isMobile) return;
  await page.locator("[data-news=desk] h3 button").click();
  await item(page).getByRole("button", { name: title }).click();
  await expectList();
});
