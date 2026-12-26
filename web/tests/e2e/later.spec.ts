import { expect, test } from "./setup.ts";
import { commandKey, messageBox } from "./steps.ts";

const LATER = /\/assets\/(chat|places|files)-[^/]+\.js$/;

test("the list of chats is there before anything else has come, and the rest follows by itself", async ({ page, core }) => {
  const asked: string[] = [];
  let letGo = () => {};
  const held = new Promise<void>((go) => (letGo = go));
  await page.route(LATER, async (route) => {
    asked.push(route.request().url().split("/").at(-1)!.split("-")[0]!);
    await held;
    await route.continue();
  });
  // Safari calls a page whole only when these are there as well.
  await page.goto(`${core.url}/chats`, { waitUntil: "commit" });
  await expect(page.getByRole("main").getByRole("link", { name: /Загрузка видео/ }).first()).toBeVisible();
  await expect.poll(() => asked).toContain("chat");
  letGo();
  await expect.poll(() => new Set(asked)).toEqual(new Set(["chat", "places", "files"]));
});

test("a page that was open during an update comes back whole, in the place that was wanted and with what was typed", async ({ page, core }) => {
  let isGone = true;
  await page.route(LATER, (route) => (isGone && /places-/.test(route.request().url()) ? route.fulfill({ status: 404 }) : route.continue()));
  await page.goto(`${core.url}/chat/video`);
  await messageBox(page).fill("Не потеряй");
  // What was to be fetched ahead did not come, and nobody has noticed it.
  await page.waitForTimeout(1_000);
  await expect(messageBox(page)).toHaveValue("Не потеряй");
  isGone = false;
  await page.keyboard.press(`${await commandKey(page)}+k`);
  await expect(page.getByRole("dialog").getByRole("combobox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(messageBox(page)).toHaveValue("Не потеряй");
});

test("without a way to the Mac a part waits, and is there as soon as the Mac is", async ({ page, core }) => {
  let isAway = true;
  await page.route(LATER, (route) => (isAway && /places-/.test(route.request().url()) ? route.abort() : route.continue()));
  await page.goto(`${core.url}/chat/video`);
  await expect(messageBox(page)).toBeVisible();
  await page.waitForTimeout(1_000);
  await page.route("**/api/hello", (route) => (isAway ? route.abort() : route.continue()));
  await page.evaluate(() => window.history.pushState({}, "", "/settings/notices"));
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
  // Whoever waits for longer than a moment sees that something is coming.
  await expect(page.getByRole("main").getByRole("status", { name: "Загружаю" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Уведомления", exact: true })).toHaveCount(0);
  isAway = false;
  await expect(page.getByRole("region", { name: "Уведомления", exact: true })).toBeVisible({ timeout: 15_000 });
});
