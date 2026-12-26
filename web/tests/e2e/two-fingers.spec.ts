import type { Page } from "@playwright/test";
import { expect, isWide, test } from "./setup.ts";

test.skip(({ viewport }) => !isWide(viewport?.width), "a trackpad belongs to a Mac");

/** As a hand does it: a piece at a time, and then nothing for a moment. */
async function push(page: Page, aside: number, times = 8) {
  for (let time = 0; time < times; time += 1) await page.mouse.wheel(aside, 0);
}
const rest = (page: Page) => page.waitForTimeout(300);
const arrow = (page: Page) => page.locator(".two-fingers");

test("two fingers to the side lead back and forward in the app, one step for each movement", async ({ page, core }) => {
  core.app = { atLogin: false };
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("link", { name: "Настройки" }).first().click();
  await expect(page).toHaveURL(/\/settings/);
  await page.mouse.move(700, 400);

  await push(page, -30, 3);
  await expect(arrow(page)).toHaveAttribute("data-way", "back");
  await expect(page).toHaveURL(/\/settings/);
  await rest(page);
  await expect(arrow(page), "it was not far enough").toHaveCount(0);

  await push(page, -30, 20);
  await expect(page).toHaveURL(/\/chat\/safari$/);
  await rest(page);
  await expect(page, "what still rolls on is no second step").toHaveURL(/\/chat\/safari$/);
  await push(page, 30);
  await expect(page).toHaveURL(/\/settings/);
});

test("what moves to the side itself keeps the two fingers", async ({ page, core }) => {
  core.app = { atLogin: false };
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto(`${core.url}/chat/safari`);
  await page.goto(`${core.url}/board`);
  const column = page.getByRole("region").first();
  await expect(column).toBeVisible();
  await column.hover();
  await push(page, 40);
  await rest(page);
  await push(page, -40, 30);
  await rest(page);
  await expect(page).toHaveURL(/\/board/);
});

test("in a browser the page leaves them to the browser", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("link", { name: "Настройки" }).first().click();
  await page.mouse.move(700, 400);
  await push(page, -30, 12);
  await rest(page);
  await expect(page).toHaveURL(/\/settings/);
});
