import { expect, test } from "./setup.ts";
import { commandKey, messageBox } from "./steps.ts";

const LATER = /\/assets\/(chat|places|files)-[^/]+\.js$/;

test("the list of chats is there before anything else has come, and the rest follows by itself, the chat first", async ({ page, core }) => {
  const asked: string[] = [];
  let [begin, letGo] = [() => {}, () => {}];
  const begun = new Promise<void>((go) => (begin = go));
  const held = new Promise<void>((go) => (letGo = go));
  await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await begun;
    await route.continue();
  });
  await page.route(LATER, async (route) => {
    asked.push(route.request().url().split("/").at(-1)!.split("-")[0]!);
    await held;
    await route.continue();
  });
  // Safari calls a page whole only when these are there as well.
  await page.goto(`${core.url}/chats`, { waitUntil: "commit" });
  // Whatever came beside the first script would make it late on a slow line.
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);
  begin();
  await expect(page.getByRole("main").getByRole("link", { name: /Загрузка видео/ }).first()).toBeVisible();
  await expect.poll(() => asked).toEqual(["chat"]);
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

test("whoever presses the keys of the search and types at once writes into the search, also when the rest of it is still on its way", async ({ page, core }) => {
  let letGo = () => {};
  const held = new Promise<void>((go) => (letGo = go));
  await page.route(/\/assets\/places-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`${core.url}/chat/safari`, { waitUntil: "commit" });
  await messageBox(page).focus();
  await page.keyboard.press(`${await commandKey(page)}+k`);
  await page.keyboard.type("загрузка");
  const search = page.getByRole("dialog", { name: "Поиск" });
  await expect(search.getByRole("searchbox")).toHaveValue("загрузка");
  letGo();
  await expect(search.getByRole("combobox")).toHaveValue("загрузка");
  await expect(search.getByRole("combobox")).toBeFocused();
  await expect(search.getByRole("option", { name: /Загрузка видео/ }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(messageBox(page)).toHaveValue("");
});

for (const { path, file, name } of [
  { path: "/chronicle", file: "chronicle-screen", name: "Летопись" },
  { path: "/settings/wardrobe", file: "wardrobe", name: "Темы" },
]) {
  test(`a place that hardly anybody goes to says that it is coming, and comes back whole after an update: ${file}`, async ({ page, core }) => {
    let letGo = () => {};
    const held = new Promise<void>((go) => (letGo = go));
    let loaded = 0;
    page.on("request", (request) => void (request.isNavigationRequest() && (loaded += 1)));
    await page.route(new RegExp(`/assets/${file}-[^/]+\\.js$`), async (route) => {
      await held;
      // Only the page from before the update asks for a file that is gone.
      await (loaded === 1 ? route.fulfill({ status: 404 }) : route.continue());
    });
    await page.goto(core.url + path, { waitUntil: "commit" });
    const main = page.getByRole("main");
    await expect(main.getByRole("status", { name: "Загружаю" })).toBeVisible();
    letGo();
    await expect(main.getByRole("heading", { name, exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}
