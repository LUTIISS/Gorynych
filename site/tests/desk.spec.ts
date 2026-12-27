import { expect, type Page, test } from "@playwright/test";
import { heroes } from "../src/looks.ts";
import { texts } from "../src/text.ts";
import { complaints } from "./steps.ts";

// The companion: on the desktop in his window, where he can be answered, and out of it, at the edge of the page.

const { desk: words, out, news, download } = texts.ru;
const desk = (page: Page) => page.locator("[data-news=desk] .room");
const onTheDesk = (page: Page, name: string) => desk(page).getByRole("button", { name, exact: true });
const shows = (page: Page) => desk(page).locator(".desk").getAttribute("data-shows");
const him = (page: Page) => page.getByRole("complementary", { name: out.label });
const himself = (page: Page) => him(page).getByRole("button", { name: out.label, exact: true });
const letOut = (page: Page) => page.getByRole("button", { name: out.let });

/** Where there is room the windows take turns, and his is not the first one. */
const openHis = (page: Page) => page.getByRole("button", { name: news.items.desk[0]! }).click();

/** To his window, which comes when somebody is near. */
async function come(page: Page) {
  await page.goto("/");
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator(".wardrobe")).toBeVisible();
  if (await page.locator(".fresh h3").getByRole("button").count()) await openHis(page);
  await page.locator("[data-news=desk] .pane").scrollIntoViewIfNeeded();
  await expect(desk(page)).toBeAttached();
}

test("the companion on the desktop is given a yes, and says once that it is over", async ({ page }) => {
  const all = complaints(page);
  await come(page);
  const says = desk(page).getByRole("group");
  await expect(says).toContainText(words.asks);
  await expect(says).toContainText(words.command);
  await onTheDesk(page, words.allow).click();
  await expect(says, "while the work goes on he says nothing").toHaveCount(0);
  await expect(says).toContainText(words.over);
  await expect(says).not.toContainText(words.command);
  await onTheDesk(page, words.goOn).click();
  await expect(says).toHaveCount(0);
  expect(all).toEqual([]);
});

test("a press on him brings the slate for a task, and another one takes it away again", async ({ page }) => {
  await come(page);
  await onTheDesk(page, words.he).click();
  expect(await shows(page)).toBe("slate");
  await expect(desk(page).locator(".slate")).toContainText("Собери страницу доставки");
  await expect(desk(page).getByRole("group")).toHaveCount(0);
  await onTheDesk(page, words.he).click();
  await expect(desk(page).getByRole("group")).toContainText(words.asks);
  // A no is a no.
  await onTheDesk(page, words.deny).click();
  expect(await shows(page)).toBe("quiet");
});

test("whoever was chosen in the wardrobe stands on the desktop as well", async ({ page }) => {
  await come(page);
  const drawn = () => desk(page).locator(".figure").innerHTML();
  const seen = new Set([await drawn()]);
  for (const _ of heroes.slice(1)) {
    await page.getByRole("button", { name: texts.ru.looks.next }).click();
    seen.add(await drawn());
  }
  expect(seen.size).toBe(heroes.length);
});

test("he can be let out onto the page, is not on his Dock then, and one press sends him away for good", async ({ page, isMobile }) => {
  const all = complaints(page);
  await come(page);
  await expect(him(page)).toBeHidden();
  await letOut(page).click();
  await expect(him(page)).toBeVisible();
  await expect(him(page)).toContainText(out.hello[2]!);
  await expect(onTheDesk(page, words.he)).toHaveCount(0);
  // He is nobody's obstacle: nothing of him lies beyond the edge, and the page does not become wider.
  const { right, bottom } = await him(page).locator(".body").evaluate(async (one) => {
    await Promise.all(one.getAnimations().map(({ finished }) => finished));
    return one.getBoundingClientRect().toJSON();
  });
  const { width, height } = page.viewportSize()!;
  expect(right).toBeLessThanOrEqual(width);
  expect(Math.round(bottom)).toBe(await page.evaluate(() => innerHeight));
  expect(height).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await him(page).getByRole("button", { name: out.goOn }).click();
  await expect(him(page).getByRole("status")).toBeHidden();

  if (!isMobile) await himself(page).hover();
  await him(page).getByRole("button", { name: out.hide }).click();
  await expect(onTheDesk(page, words.he), "he is back on his Dock").toBeVisible();
  await page.locator(".apart").scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  expect(await him(page).getAttribute("data-state"), "and does not come back by himself").toBe("away");
  expect(all).toEqual([]);
});

test("whoever turns a tablet while he is out finds only one of him", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has the same side both ways");
  await page.setViewportSize({ width: 834, height: 1112 });
  await come(page);
  await letOut(page).click();
  await page.setViewportSize({ width: 1112, height: 834 });
  // The windows for this side come one after the other.
  await expect(page.locator(".fresh h3").getByRole("button")).toHaveCount(Object.keys(news.items).length);
  await expect(page.locator(".fresh .room")).toHaveCount(Object.keys(news.items).length);
  await openHis(page);
  await expect(desk(page).locator(".dock")).toBeVisible();
  await expect(onTheDesk(page, words.he)).toHaveCount(0);
  await expect(him(page)).toBeVisible();
});

test("at the end of the page he says once what it needs now, to whoever has let him out", async ({ page }) => {
  await come(page);
  await letOut(page).click();
  await him(page).getByRole("button", { name: out.goOn }).click();
  await page.locator(".apart").scrollIntoViewIfNeeded();
  await expect(him(page).getByRole("status")).toContainText(out.end[2]!);
  await expect(him(page).getByRole("link", { name: download })).toHaveAttribute("href", /releases/);
  await him(page).getByRole("button", { name: out.later }).click();
  await page.locator("#asked").scrollIntoViewIfNeeded();
  await page.locator(".apart").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await expect(him(page).getByRole("status")).toBeHidden();
});

test("for those who want no motion he stays in his window, and nobody looks over any edge", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await come(page);
  await expect(page.getByRole("heading", { name: news.items.desk[0]! })).toBeVisible();
  await expect(letOut(page)).toHaveCount(0);
  await page.locator(".apart").scrollIntoViewIfNeeded();
  await expect(him(page)).toHaveCount(0);
  // A yes counts at once.
  await onTheDesk(page, words.allow).click();
  await expect(desk(page).getByRole("group")).toContainText(words.over);
});
