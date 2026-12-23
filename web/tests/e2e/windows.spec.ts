import type { Page } from "@playwright/test";
import { expect, isWide, test } from "./setup.ts";
import { commandKey, lanes, messageBox, thread } from "./steps.ts";

const row = (page: Page, title: RegExp) => page.getByRole("complementary").getByRole("link", { name: title });

test("a chat is taken out into a window of its own, with the words that were begun", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has no windows to put side by side");
  await page.goto(`${core.url}/chat/order`);
  await messageBox(page).fill("Начал писать");
  const opened = page.waitForEvent("popup");
  await page.getByRole("main").getByRole("button", { name: "В отдельном окне" }).click();
  const own = await opened;
  await expect(own).toHaveURL(`${core.url}/w/order`);
  expect(await own.evaluate(() => window.name)).toBe("chat-order");

  // Named by the chat and by what waits in it, not by the page.
  await expect(own).toHaveTitle("(1) Порядок лимитов в боковой панели");
  await expect(own.getByRole("heading", { level: 1 })).toHaveText("Порядок лимитов в боковой панели");
  await expect(own.getByText("fugue", { exact: true })).toBeVisible();
  await expect(messageBox(own)).toHaveValue("Начал писать");
  await expect(own.getByRole("complementary")).toHaveCount(0);
  await expect(own.getByRole("navigation")).toHaveCount(0);
  await expect(own.getByRole("link", { name: "Назад" })).toHaveCount(0);

  await own.getByRole("button", { name: "Разрешить" }).click();
  await expect(own).toHaveTitle("Порядок лимитов в боковой панели");
  await own.getByRole("button", { name: "Участники и настройки" }).click();
  await expect(own.getByRole("dialog", { name: "Участники и настройки" })).toBeVisible();
  await own.getByRole("button", { name: "Закрыть" }).click();

  // From a window the search leads to other windows, and this one stays with its chat.
  await own.keyboard.press(`${await commandKey(own)}+k`);
  await own.keyboard.type("safari");
  await expect(own.getByRole("option", { name: /Подложка вкладки растягивается в Safari/ }).first()).toBeVisible();
  const next = own.waitForEvent("popup");
  await own.keyboard.press("Enter");
  await (await next).close();
  await expect(own.getByRole("dialog")).toHaveCount(0);
  await expect(own).toHaveURL(`${core.url}/w/order`);

  // Once more: the same window, as it was, and not a second one.
  await messageBox(own).fill("Пишу дальше");
  await page.getByRole("main").getByRole("button", { name: "В отдельном окне" }).click();
  await page.waitForTimeout(300);
  expect(own.context().pages()).toHaveLength(2);
  await expect(messageBox(own)).toHaveValue("Пишу дальше");
  expect(core.sent("/api/stream")).toHaveLength(2);

  core.state.chats = core.state.chats.filter(({ id }) => id !== "order");
  core.push({ type: "chat_gone", id: "order" });
  await expect(own.getByRole("heading", { level: 1, name: "Такого чата нет" })).toBeVisible();
  const closed = own.waitForEvent("close");
  await own.getByRole("button", { name: "Закрыть окно" }).click();
  await closed;
});

test("Command, the middle button and the menu open a chat in a window and leave the page where it is", async ({
  page,
  core,
  viewport,
}) => {
  test.skip(!isWide(viewport?.width), "a phone has no windows to put side by side");
  await page.goto(`${core.url}/chat/safari`);
  const ways: [string, RegExp, (link: ReturnType<typeof row>) => Promise<void>][] = [
    ["video", /Загрузка видео/, (link) => link.click({ modifiers: ["ControlOrMeta"] })],
    ["toast", /Уведомление после/, (link) => link.click({ button: "middle" })],
    [
      "cases",
      /Тексты для трёх/,
      async (link) => {
        await link.click({ button: "right" });
        await page.getByRole("menuitem", { name: "В отдельном окне" }).click();
      },
    ],
  ];
  for (const [id, title, open] of ways) {
    const opened = page.waitForEvent("popup");
    await open(row(page, title));
    await expect(await opened).toHaveURL(`${core.url}/w/${id}`);
  }
  expect(page.context().pages()).toHaveLength(4);
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
});

test("a browser that refuses a window is told about, and the app that opens it by itself is not", async ({
  page,
  core,
  browser,
  viewport,
}) => {
  test.skip(!isWide(viewport?.width), "a phone has no windows to put side by side");
  const button = (where: Page) => where.getByRole("main").getByRole("button", { name: /^В отдельном окне/ });
  const refuse = () => {
    window.open = () => null;
  };
  await page.addInitScript(refuse);
  await page.goto(`${core.url}/chat/safari`);
  await button(page).click();
  await expect(page.getByText("Браузер не дал открыть окно.")).toBeVisible();

  const agent = await page.evaluate(() => navigator.userAgent);
  const app = await browser.newContext({ userAgent: `${agent} Fugue/0123456789` });
  await app.addCookies([core.cookie]);
  const inApp = await app.newPage();
  await inApp.addInitScript(refuse);
  await inApp.goto(`${core.url}/chat/safari`);
  await expect(button(inApp)).toHaveAttribute("title", "В отдельном окне, Shift+Cmd+N");
  await button(inApp).click();
  await inApp.waitForTimeout(300);
  await expect(inApp.getByText("Браузер не дал открыть окно.")).toHaveCount(0);
  expect(await inApp.content()).not.toContain("0123456789");
  await app.close();
});

test("the smallest window of the app still has room to read and to write", async ({ page, core }) => {
  await page.setViewportSize({ width: 380, height: 420 });
  await page.goto(`${core.url}/w/video`);
  await expect(lanes(page, "Claude")).toContainText("Обрыв не случайный");
  expect(await thread(page).evaluate((view) => view.clientHeight)).toBeGreaterThan(200);
  await expect(messageBox(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: /^Режим/ })).toBeInViewport({ ratio: 1 });
});
