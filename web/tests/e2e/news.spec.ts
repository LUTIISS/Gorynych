import type { Page } from "@playwright/test";
import { pretendOthers } from "../mock/others.ts";
import { install, letIn, test } from "./face-steps.ts";
import { news, pretendNews, setNews } from "./news-steps.ts";
import { pretendDisk } from "./phone-scenes.ts";
import { expect } from "./setup.ts";
import { lanes, messageBox } from "./steps.ts";

const OFFER = "Присылать сюда, когда агент закончил или спрашивает?";

const settings = (page: Page) => page.getByRole("region", { name: "Уведомления", exact: true });
const here = (page: Page) => settings(page).getByRole("switch", { name: /^Присылать на/ });
/** The person is back at the phone. */
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

/** Everything the page needs to open without the Mac: itself, its code, its styles and the letters it has used. */
const isKept = (page: Page) =>
  expect
    .poll(async () => {
      const kept = await page.evaluate(async () => (await (await caches.open("gorynych-page")).keys()).map(({ url }) => url));
      return ["/", ".js", ".css", "cyrillic-wght-normal", "webmanifest"].filter((part) => !kept.some((url) => url.includes(part)));
    })
    .toEqual([]);

test("the page on the Home Screen offers news once, and the system is asked right from the touch", async ({ page, context, core, phone }) => {
  await install(page);
  await letIn(context, core, phone);
  await pretendNews(page);
  await page.goto(`${core.phoneUrl}/chats`);
  await expect(page.getByText(OFFER)).toBeVisible();
  expect((await news(page)).asked).toEqual([]);
  await page.getByRole("button", { name: "Включить" }).click();
  await expect(page.getByText(OFFER)).toHaveCount(0);
  await expect(page.getByText("Готово. Сюда придёт, когда агент закончит или спросит.")).toBeVisible();
  expect(await news(page)).toMatchObject({ asked: [true], subscribed: true });
  expect(core.news.get("iphone")).toMatchObject({ endpoint: "https://web.push.apple.com/abc", keys: { p256dh: "BC", auth: "BT" } });

  await page.goto(`${core.phoneUrl}/settings/notices`);
  await expect(here(page)).toBeChecked();
  await here(page).click();
  await expect(here(page)).not.toBeChecked();
  expect(core.news.size).toBe(0);
  expect((await news(page)).subscribed).toBe(false);
  // iOS lets a page subscribe again without a word, so a no has to be remembered.
  await page.reload();
  await expect(here(page)).not.toBeChecked();
  expect((await news(page)).subscribed).toBe(false);
  // Whoever has switched it off has been asked, and is not asked again.
  await page.goto(`${core.phoneUrl}/chats`);
  await expect(page.getByRole("link", { name: /Порядок лимитов/ }).first()).toBeVisible();
  await expect(page.getByText(OFFER)).toHaveCount(0);
});

test("«Не сейчас» is remembered on the Mac, for this device only", async ({ page, context, core, phone }) => {
  await install(page);
  await letIn(context, core, phone);
  await pretendNews(page);
  await page.goto(`${core.phoneUrl}/chats`);
  await page.getByRole("button", { name: "Не сейчас" }).click();
  await expect(page.getByText(OFFER)).toHaveCount(0);
  await expect.poll(() => core.state.settings).toEqual({ noNewsOn: ["iphone"] });
  await page.reload();
  await expect(page.getByRole("link", { name: /Порядок лимитов/ }).first()).toBeVisible();
  await expect(page.getByText(OFFER)).toHaveCount(0);
  // Another device has another owner of the moment.
  core.state.settings = { noNewsOn: ["ipad"] };
  await page.reload();
  await expect(page.getByText(OFFER)).toBeVisible();
});

test("a no of the system is told together with the place where it can be taken back", async ({ page, context, core, phone, isMobile }) => {
  await install(page);
  await letIn(context, core, phone);
  await pretendNews(page, { says: "denied" });
  await page.goto(`${core.phoneUrl}/settings/notices`);
  await here(page).click();
  await expect(here(page)).toBeDisabled();
  await expect(settings(page)).toContainText(isMobile ? "Настройки, Уведомления, Горыныч" : "Разреши их в настройках сайта");
  expect(core.news.size).toBe(0);
  await page.goto(`${core.phoneUrl}/chats`);
  await expect(page.getByRole("link", { name: /Порядок лимитов/ }).first()).toBeVisible();
  await expect(page.getByText(OFFER)).toHaveCount(0);

  // It is allowed there, and that is a yes. Nobody has to say it a second time here.
  await page.goto(`${core.phoneUrl}/settings/notices`);
  await expect(here(page)).toBeDisabled();
  await setNews(page, { permission: "granted", says: "granted" });
  await comeBack(page);
  await expect(here(page)).toBeChecked();
  expect(core.news.has("iphone")).toBe(true);
});

test("what iOS has taken back is asked for anew, and an address that the Mac does not have any more is not given out again", async ({
  page,
  context,
  core,
  phone,
}) => {
  await install(page);
  await letIn(context, core, phone);
  // The person had said yes, and iOS has dropped the subscription without a word.
  await pretendNews(page, { permission: "granted" });
  await page.goto(`${core.phoneUrl}/settings/notices`);
  await expect(here(page)).toBeChecked();
  expect(core.news.get("iphone")).toMatchObject({ endpoint: "https://web.push.apple.com/abc" });
  // The service has said that nobody is there any more, so the Mac has forgotten it, and only the phone still believes in it.
  core.news.clear();
  await page.reload();
  await expect.poll(() => core.news.get("iphone")?.endpoint).toBe("https://web.push.apple.com/abc2");
  expect((await news(page)).asked).toEqual([]);
});

test("a page that has slept for hours on the phone looks after its subscription when it is wanted again", async ({ page, context, core, phone }) => {
  await page.clock.install();
  await install(page);
  await letIn(context, core, phone);
  await pretendNews(page, { permission: "granted", subscribed: true, made: 1 });
  core.news.set("iphone", {});
  await page.goto(`${core.phoneUrl}/chats`);
  // It has looked once by itself, as at every opening, and found everything in its place.
  await expect.poll(() => core.sent("GET /api/push").length).toBeGreaterThan(0);
  await setNews(page, { subscribed: false });
  await comeBack(page);
  await page.waitForTimeout(300);
  expect((await news(page)).subscribed).toBe(false);
  // Not at every glance, and not longer than an hour.
  await page.clock.fastForward(61 * 60_000);
  await comeBack(page);
  await expect.poll(async () => (await news(page)).subscribed).toBe(true);
});

test("one can see whether anything arrives at all, and what to do when nothing does", async ({ page, context, core, phone, isMobile }) => {
  await install(page);
  await letIn(context, core, phone);
  await pretendNews(page, { permission: "granted", subscribed: true, made: 1 });
  core.news.set("iphone", {});
  await page.goto(`${core.phoneUrl}/settings/notices`);
  await expect(settings(page)).toContainText("Сюда ещё ничего не уходило.");
  const answer = core.hold("/api/push/try");
  await settings(page).getByRole("button", { name: "Прислать пробное" }).click();
  await expect(settings(page).getByRole("status")).toHaveText("Сверни Горыныча или заблокируй экран. Придёт через пять секунд.");
  answer();
  await expect(settings(page).getByRole("status")).toContainText(/Последнее: \d\d:\d\d, пробное\.\s*Служба уведомлений приняла его\./);
  if (isMobile) {
    await settings(page).getByText("Не приходят?").click();
    await expect(settings(page).getByRole("listitem")).toHaveCount(5);
    await expect(settings(page)).toContainText("Выбери её в «Доставке уведомлений», а не «Сводку по расписанию».");
  }
  // Until 0.12.1 nobody could see that.
  core.service = { why: "TLS required, but transport is unsecured" };
  await settings(page).getByRole("button", { name: "Прислать пробное" }).click();
  await expect(settings(page).getByRole("status")).toContainText("Mac не дозвонился до службы уведомлений.");
  core.service = { status: 403, why: "BadJwtToken" };
  await settings(page).getByRole("button", { name: "Прислать пробное" }).click();
  await expect(settings(page).getByRole("status")).toContainText("Служба уведомлений не приняла его: BadJwtToken.");
  // The service does not know the address any more. The page has another one before the person has read that.
  core.service = { status: 410, why: "Unregistered" };
  await settings(page).getByRole("button", { name: "Прислать пробное" }).click();
  await expect(settings(page).getByRole("status")).toContainText("больше не знает этот адрес");
  await expect.poll(() => core.news.get("iphone")?.endpoint).toBe("https://web.push.apple.com/abc2");
});

test("the Mac says which phones get news, and can try one while it lies beside it", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/notices`);
  await expect(settings(page)).toContainText("Ни один телефон ещё не просил уведомлений.");
  core.news.set("iphone", {});
  await page.reload();
  const row = settings(page).getByRole("listitem").filter({ hasText: "iPhone" });
  await expect(row).toContainText("Туда ещё ничего не уходило.");
  await row.getByRole("button", { name: "Прислать пробное" }).click();
  await expect(row).toContainText("Ушло. Посмотри на iPhone.");
  expect(core.sent("POST /api/push/try").at(-1)!.body).toEqual({ device: "iphone" });
  core.service = { status: 410 };
  await row.getByRole("button", { name: "Прислать пробное" }).click();
  await expect(row).toContainText("На самом телефоне сейчас выключены.");
});

test("in Safari it is said that iOS wants the Home Screen first, and how to get there", async ({ page, context, core, phone, isMobile }) => {
  test.skip(!isMobile, "other browsers get news without that");
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings/notices`);
  await expect(settings(page)).toContainText("только когда Горыныч стоит на экране «Домой»");
  await expect(settings(page).getByRole("listitem")).toHaveCount(3);
  await expect(settings(page)).toContainText("Выбери «На экран „Домой“»");
  // In the list it is not said: there one looks for a chat.
  await page.goto(`${core.phoneUrl}/chats`);
  await expect(page.getByRole("link", { name: /Порядок лимитов/ }).first()).toBeVisible();
  await expect(page.getByText(OFFER)).toHaveCount(0);
});

test("on the Mac there is nothing of it: the app has notices of its own", async ({ page, core }) => {
  await pretendNews(page);
  await page.goto(`${core.url}/settings/notices`);
  await expect(settings(page)).toContainText("Их показывает приложение на Mac");
  await expect(here(page)).toHaveCount(0);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});

test("a device that the Mac knows under a new name keeps its news without being asked", async ({ page, context, core, phone }) => {
  await install(page);
  await letIn(context, core, phone);
  await pretendNews(page, { permission: "granted", subscribed: true });
  await page.goto(`${core.phoneUrl}/chats`);
  await expect.poll(() => core.news.has("iphone")).toBe(true);
  expect((await news(page)).asked).toEqual([]);
});

test("whoever opens a chat has seen its news: the notice goes, and the number on the icon follows", async ({ page, context, core, phone }) => {
  await install(page);
  await letIn(context, core, phone);
  // One waits for an answer, one has failed, one was read on the Mac meanwhile.
  await pretendNews(page, { permission: "granted", subscribed: true, notices: ["order", "toast", "safari"], badge: 5 });
  await page.goto(`${core.phoneUrl}/chats`);
  await expect.poll(async () => (await news(page)).notices).toEqual(["order", "toast"]);
  const before = (await news(page)).badge!;
  expect(before).toBeGreaterThanOrEqual(2);

  await page.goto(`${core.phoneUrl}/chat/toast`);
  await expect.poll(async () => (await news(page)).notices).toEqual(["order"]);
  await expect.poll(async () => (await news(page)).badge).toBe(before - 1);

  // Somebody has read everything else on the Mac.
  for (const chat of core.state.chats) {
    chat.unread = false;
    for (const member of chat.members) member.state = "idle";
    core.pushChat(chat.id);
  }
  await expect.poll(() => news(page)).toMatchObject({ notices: [], badge: 0 });
});

test("a touched notice leads to its chat, and what was typed in another one stays", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  await pretendDisk(page, core);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  await messageBox(page).fill("Недописанное");
  // What public/sw.js writes down before it brings the page to the front.
  const wish = (path: string, ago = 0) =>
    page.evaluate(
      async ({ path, at }) => (await caches.open("gorynych-wish")).put("/wish", new Response(JSON.stringify({ path, at }))),
      { path, at: Date.now() - ago },
    );
  await wish("/chat/order");
  await comeBack(page);
  await expect(page).toHaveURL(`${core.phoneUrl}/chat/order`);
  await expect(page.getByRole("button", { name: "Разрешить" })).toBeVisible();
  await page.goBack();
  await expect(messageBox(page)).toHaveValue("Недописанное");
  // The wish was fulfilled, and one from long ago is none any more.
  await comeBack(page);
  await wish("/chat/order", 120_000);
  await comeBack(page);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  await expect(page).toHaveURL(`${core.phoneUrl}/chat/safari`);

  // iOS may begin the page at its first address instead of the wanted one.
  await wish("/chat/video");
  await page.goto(`${core.phoneUrl}/`);
  await expect(page).toHaveURL(`${core.phoneUrl}/chat/video`);
  await expect(page.getByRole("heading", { level: 1, name: /Загрузка видео/ })).toBeVisible();
});

test("while the Mac sleeps our own page opens and says so, and goes on by itself when it wakes up", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  core.state.settings = { palette: "night", theme: "dark" };
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  await isKept(page);
  await core.stop();
  await page.goto(`${core.phoneUrl}/chat/order`);
  // A phone far away says so after five seconds, and where the way ends. Here nobody listens at the address any more.
  await expect(page.getByRole("heading", { name: "Дорога до Mac обрывается сразу" })).toBeVisible({ timeout: 12_000 });
  // In the look of the person, and with nothing of the chats: those were never kept.
  await expect(page.locator("html")).toHaveAttribute("data-palette", "night");
  await expect(page.getByText("Порядок лимитов")).toHaveCount(0);
  const kept = await page.evaluate(async () => {
    const names = await caches.keys();
    const all = await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname)));
    return all.flat();
  });
  expect(kept.filter((path) => path.startsWith("/api"))).toEqual([]);
  await core.wakeUp();
  await expect(page.getByRole("button", { name: "Разрешить" })).toBeVisible({ timeout: 12_000 });
});

test("letters that are still on their way when the page is first opened are kept as well", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  await page.route("**/*.woff2", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await isKept(page);
});

test("without a network the phone is blamed, not the Mac", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/`);
  await isKept(page);
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "onLine", { get: () => false }));
  await pretendOthers(context, { internet: false, tailscale: false });
  await core.stop();
  await page.goto(`${core.phoneUrl}/`);
  await expect(page.getByRole("heading", { name: "Здесь нет интернета" })).toBeVisible({ timeout: 12_000 });
});
