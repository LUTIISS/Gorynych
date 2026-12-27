import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf } from "./steps.ts";

// An app is no sheet of paper: words are marked where a hand begins in them, and nowhere else.

const marked = (page: Page) => page.evaluate(() => getSelection()?.toString().trim() ?? "");

async function pull(page: Page, from: { x: number; y: number }, by: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 5 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 5 });
  await page.mouse.up();
}

test.beforeEach(({ viewport }) => {
  test.skip(!isWide(viewport?.width), "a finger marks by holding, and there is no list beside the page");
});

test("a hand that misses the edge of the list marks nothing, whichever side of it it has met", async ({ page, core }) => {
  await page.goto(`${core.url}/accounts`);
  const list = await boxOf(page.getByRole("complementary", { name: word("Боковая панель", "Sidebar") }));
  await expect(page.getByRole("heading", { name: "Claude", exact: true })).toBeVisible();
  const edge = list.x + list.width;
  for (const [place, x] of [
    ["among the chats", edge - 60],
    ["just before the edge", edge - 12],
    ["just behind it", edge + 14],
    ["beside the words of the page", edge + 40],
  ] as const) {
    for (const y of [140, 420]) {
      await pull(page, { x, y }, { x: 420, y: 260 });
      expect(await marked(page), `${place}, at ${y}`).toBe("");
    }
  }
});

test("the edge is met from a little way off, and the list gets wider", async ({ page, core }) => {
  await page.goto(`${core.url}/accounts`);
  const list = page.getByRole("complementary", { name: word("Боковая панель", "Sidebar") });
  const before = await boxOf(list);
  await pull(page, { x: before.x + before.width + 6, y: 400 }, { x: 60, y: 10 });
  await expect.poll(async () => Math.round((await boxOf(list)).width - before.width)).toBe(60);
  expect(await marked(page)).toBe("");
});

test("what is read can still be marked, by whoever begins in the words", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const words = page.getByRole("main").locator("article p").last();
  await words.scrollIntoViewIfNeeded();
  const { x, y, height } = await boxOf(words);
  await pull(page, { x: x + 2, y: y + height / 2 }, { x: 160, y: 0 });
  expect((await marked(page)).length).toBeGreaterThan(5);
});
