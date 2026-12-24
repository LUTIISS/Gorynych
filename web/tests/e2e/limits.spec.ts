import type { Page } from "@playwright/test";
import { fromAbove, someSpent } from "../mock/from-above.ts";
import { expect, test } from "./setup.ts";
import { boxOf } from "./steps.ts";

const card = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

test("every window of a subscription has a line over the last week, with a sentence for those who listen", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/accounts`);
  const own = card(page, "Claude Основная");
  await expect(own.getByRole("img", { name: "5 часов, за 7 дней до 96%" })).toBeVisible();
  await expect(own.getByRole("img", { name: "Неделя, за 7 дней до 56%" })).toBeVisible();
  await expect(own).toContainText("За 7 дней доходило до 96%, чаще всего заполнялось окно «5 часов».");
  // A window empties in one moment: the line falls straight down, and nights are left empty.
  const line = own.getByRole("img", { name: /^5 часов/ }).locator("path[fill=none]");
  expect(await line.count()).toBeGreaterThanOrEqual(7);
  expect(await line.nth(1).getAttribute("d")).toMatch(/H[\d.]+V[\d.]+/);
  // Nothing was noted about this one yet.
  await expect(card(page, "Antigravity Основная")).toContainText("История копится, пока Горыныч работает.");
});

test("a month is one press away and stays in the address", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/accounts`);
  await page.getByRole("radio", { name: "30 дней" }).check();
  await expect(card(page, "Claude Основная").getByRole("img", { name: /^Неделя, за 30 дней до \d+%$/ })).toBeVisible();
  expect(core.sent("GET /api/limits").map(({ path }) => path)).toEqual(["/api/limits?days=7", "/api/limits?days=30"]);
  await page.reload();
  await expect(page.getByRole("radio", { name: "30 дней" })).toBeChecked();
  await page.getByRole("radio", { name: "7 дней" }).check();
  await expect(page).toHaveURL(`${core.url}/accounts`);
});

test("under the pointer stands how full it was, and when", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a finger taps, the rest is the same");
  fromAbove(core);
  await page.goto(`${core.url}/accounts`);
  const picture = card(page, "Claude Основная").getByRole("img", { name: /^5 часов/ });
  const box = await boxOf(picture);
  await page.mouse.move(box.x + box.width - 0.2, box.y + 20);
  await expect(picture).toContainText("71%");
  await page.mouse.move(box.x + 3, box.y + 20);
  await expect(picture).not.toContainText("71%");
  await expect(picture).toContainText(/\d+%/);
  await page.mouse.move(box.x, box.y - 60);
  await expect(picture).toHaveText("");
});

test("a subscription that was never full says so without a warning", async ({ page, core }) => {
  core.above.spent = someSpent("claude/own", 30, 12).map((one) => ({
    ...one,
    points: one.points.map(([at, percent]) => [at, Math.round(percent / 3)]),
  }));
  await page.goto(`${core.url}/accounts`);
  await expect(card(page, "Claude Основная")).toContainText("За 7 дней не больше 32%.");
  await expect(card(page, "Claude Основная").getByRole("img", { name: "5 часов, за 7 дней до 32%" })).toBeVisible();
});
