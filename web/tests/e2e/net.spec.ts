import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, lanes, messageBox } from "./steps.ts";

// The switch that cuts everybody who works here off from the net. For the person it is a pause, that they press or the VPN by going away.

const SINCE = "2026-12-27T11:40:00Z";

test("all agents are paused in the settings, every page says so, and one press lets them go on", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/bounds#pause`);
  const card = page.getByRole("group", { name: "Kill switch" });
  await card.getByRole("button", { name: "Пауза" }).click();
  const line = page.getByRole("status").filter({ hasText: "Все агенты на паузе. Новые сообщения отправятся, когда продолжишь." });
  await expect(line).toBeVisible();
  await expect(card.getByRole("button", { name: "Продолжить" })).toBeVisible();
  await page.goto(`${core.url}/board`);
  await expect(line).toBeVisible();
  await line.getByRole("button", { name: "Продолжить" }).click();
  await expect(line).toHaveCount(0);
  expect(core.sent("POST /api/net").map(({ body }) => body)).toEqual([{ cut: true }, { cut: false }]);
});

test("whoever was in the middle of an answer is told to be paused, in the chat and by the colour of its head", async ({ page, core, isMobile }) => {
  const [claude] = core.chat("safari").members;
  core.setMember(claude!.id, { state: "working" });
  await page.goto(`${core.url}/chat/safari`);
  const last = lanes(page, "Claude").last();
  await expect(last).toContainText("Думает");
  /** Its mark turns as long as it works, over its answer and on the chip below. */
  const turning = page.getByRole("main").locator("svg[data-busy]:not([data-pose])");
  await expect(turning).toHaveCount(2);
  core.setNet({ cut: { since: SINCE, by: "person" } });
  await expect(last).toContainText("На паузе");
  await expect(turning).toHaveCount(0);
  // Its head in the list has lost its colour, where there is a list beside the chat.
  if (!isMobile) await expect(page.getByRole("navigation").locator("[data-doing=held]").first()).toBeVisible();
  core.setNet({});
  await expect(last).toContainText("Думает");
  await expect(turning).toHaveCount(2);
  core.setNet({ cut: { since: SINCE, by: "person" } });
  await page.goto(`${core.url}/board`);
  const card = page.locator("[data-card=safari]");
  await expect(card).toBeVisible();
  await expect(card.locator("svg[data-busy]")).toHaveCount(0);
});

const byVpn = { cut: { since: SINCE, by: "vpn" }, vpn: { kind: "whole", isThere: false } } as const;
const netLine = (page: Page) => page.getByRole("status").filter({ hasText: word("агенты на паузе", "the agents are paused") });
const fallLine = (page: Page) => page.getByRole("status").filter({ hasText: word("Горыныч упал", "Gorynych has crashed") });
const topOf = async (of: ReturnType<typeof netLine>) => (await boxOf(of.locator("p"))).y;
const title = async (page: Page) => (await boxOf(page.getByRole("heading", { level: 1 }))).y;

test("the first line over a page begins below the clock of a phone, and nothing under it leaves that room again", async ({ page, core }) => {
  const CLOCK = 59;
  // No browser of a test has a notch. This is how much a phone says that it needs.
  await page.addInitScript((clock) => addEventListener("DOMContentLoaded", () => document.documentElement.style.setProperty("--safe-top", `${clock}px`)), CLOCK);
  await page.goto(`${core.url}/chat/safari`);
  const before = await title(page);
  expect(before).toBeGreaterThan(CLOCK);

  core.setNet(byVpn);
  await expect(netLine(page)).toBeVisible();
  expect(await topOf(netLine(page))).toBeGreaterThanOrEqual(CLOCK);
  const line = await boxOf(netLine(page));
  expect(line.y, "its colour goes up to the edge").toBe(0);
  expect((await title(page)) - line.height, "the title is as far below the line as it was below the clock").toBeCloseTo(before - CLOCK, 0);

  core.falls.falls();
  await expect(fallLine(page)).toBeVisible();
  expect((await topOf(fallLine(page))) - line.height, "a second one follows right after it").toBeLessThan(12);
  core.setNet({});
  await expect(netLine(page)).toHaveCount(0);
  expect(await topOf(fallLine(page)), "and is the first one when it is alone").toBeGreaterThanOrEqual(CLOCK);
  await fallLine(page).getByRole("button", { name: word("Убрать", "Dismiss") }).click();
  await expect(fallLine(page)).toHaveCount(0);
  expect(await title(page)).toBe(before);
});

test("in a window of the app the three buttons lie on the colour of the line and never on its words", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "only a Mac has such windows");
  core.app = { atLogin: false };
  core.state.net = byVpn;
  /** So much room they take, from the upper left corner. */
  const BUTTONS = { width: 76, height: 28 };
  await page.goto(`${core.url}/w/safari`);
  await expect(netLine(page)).toBeVisible();
  const [alone, line] = [await boxOf(netLine(page).locator("p")), await boxOf(netLine(page))];
  expect(alone.x).toBeLessThan(BUTTONS.width);
  expect(alone.y).toBeGreaterThanOrEqual(BUTTONS.height);
  const under = (await title(page)) - line.height;

  // Beside the list the line goes up to the edge, because there they lie over the list.
  await page.goto(`${core.url}/chat/safari`);
  await expect(netLine(page)).toBeVisible();
  const beside = await boxOf(netLine(page).locator("p"));
  expect(beside.x).toBeGreaterThanOrEqual(BUTTONS.width);
  expect(beside.y).toBeLessThan(BUTTONS.height);
  expect((await title(page)) - (await boxOf(netLine(page))).height).toBeCloseTo(under, 0);
});

test("the keys pause everybody from anywhere, and the search knows it as a kill switch", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no such keys");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).click();
  await page.keyboard.press("ControlOrMeta+Alt+Shift+KeyK");
  await expect.poll(() => core.sent("/net").at(-1)?.body).toEqual({ cut: true });
  await page.goto(`${core.url}/settings`);
  await page.getByRole("main").getByLabel("Найти настройку").first().fill("kill switch");
  await expect(page.getByRole("listbox", { name: "Найти настройку" }).getByRole("option").first()).toContainText("Kill switch");
});

const without = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "Если отключился VPN, остановить" }).getByRole("radio", { name, exact: true });

test("the VPN is looked for first, and when it goes off the page says why everybody is paused", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/bounds#net`);
  const card = page.getByRole("group", { name: "Kill switch" });
  await expect(without(page, "Ничего")).toBeChecked();
  await expect(card).toContainText("Сейчас VPN выключен. Сначала включи его.");
  await without(page, "Агентов").click();
  await expect(page.getByText("Сейчас VPN выключен. Включи его и попробуй ещё раз")).toBeVisible();
  await expect(without(page, "Ничего")).toBeChecked();

  core.sees = "whole";
  await page.reload();
  await expect(card).toContainText("Сейчас VPN включён.");
  await without(page, "Агентов").click();
  await expect(without(page, "Агентов")).toBeChecked();
  expect(core.sent("PUT /api/net/vpn").at(-1)!.body).toEqual({ stops: "agents" });

  core.setNet({ cut: { since: SINCE, by: "vpn" }, vpn: { kind: "whole", isThere: false } });
  const line = page.getByRole("status").filter({ hasText: "VPN отключился, агенты на паузе. Включится, и они продолжат сами." });
  await expect(line.getByRole("button", { name: "Продолжить без VPN" })).toBeVisible();
  core.setNet({ vpn: { kind: "whole", isThere: true } });
  await expect(line).toHaveCount(0);
});

test("macOS keeps the sites closed when it has the password, and without it all stays as it was", async ({ page, core }) => {
  core.sees = "whole";
  await page.goto(`${core.url}/settings/bounds#net`);
  const card = page.getByRole("group", { name: "Kill switch" });
  core.password = "refused";
  await without(page, "Агентов и сайты Anthropic и OpenAI").click();
  await expect.poll(() => core.sent("PUT /api/net/vpn").length).toBe(1);
  await expect(without(page, "Ничего")).toBeChecked();

  let decide = (_: "given") => {};
  core.password = new Promise((resolve) => (decide = resolve));
  await without(page, "Агентов и сайты Anthropic и OpenAI").click();
  await expect(card).toContainText("Жду пароль в окне macOS.");
  // Whoever presses something else meanwhile does not get a second window.
  await without(page, "Весь интернет").click();
  expect(core.sent("PUT /api/net/vpn")).toHaveLength(2);
  decide("given");
  await expect(without(page, "Агентов и сайты Anthropic и OpenAI")).toBeChecked();
  await expect(card).toContainText("Работает: мимо VPN не выйти.");
  await expect(page.getByText("Готово. Без VPN claude.ai и chatgpt.com теперь не откроются.")).toBeVisible();

  // Behind the lock nobody gets anywhere, so nobody is let go. The way out is the settings.
  core.setNet({ ...core.state.net, cut: { since: SINCE, by: "vpn" }, vpn: { kind: "whole", isThere: false } });
  const line = page.getByRole("status").filter({ hasText: "VPN отключился, агенты на паузе." }).first();
  await expect(line).toBeVisible();
  await expect(page.getByRole("button", { name: "Продолжить без VPN" })).toHaveCount(0);
  await page.goto(`${core.url}/board`);
  await line.getByRole("link", { name: "Настройки" }).click();
  await expect(page).toHaveURL(/settings\/bounds#net$/);
});

test("a closed internet says how one gets out when the VPN does not come up, and a broken lock is told over every page", async ({ page, core }) => {
  core.state.net = { cut: { since: SINCE, by: "vpn" }, vpn: { kind: "whole", isThere: false }, lock: { closes: "all", holds: true } };
  await page.goto(`${core.url}/settings/bounds#net`);
  await expect(without(page, "Весь интернет")).toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: "VPN отключился, интернет закрыт. Включится, и агенты продолжат сами." })).toBeVisible();
  await expect(page.getByRole("group", { name: "Kill switch" })).toContainText("Если VPN не поднимается, выбери «Агентов»");
  await page.goto(`${core.url}/chats`);
  core.setNet({ vpn: { kind: "whole", isThere: true }, lock: { closes: "all", holds: false } });
  await expect(page.getByRole("status").filter({ hasText: "Замок не держит: мимо VPN можно выйти." })).toBeVisible();
});

test("from a phone the lock is only seen, because nobody there can type the password of the Mac", async ({ page, core, context }) => {
  await context.addCookies([core.phoneCookie()]);
  core.sees = "whole";
  await page.goto(`${core.phoneUrl}/settings/bounds#net`);
  await expect(without(page, "Весь интернет")).toBeDisabled();
  await expect(page.getByRole("group", { name: "Kill switch" })).toContainText("только на самом Mac");
  await without(page, "Агентов").click();
  await expect(without(page, "Агентов")).toBeChecked();
  core.setNet({ vpn: { kind: "whole", isThere: true }, lock: { closes: "agents", holds: true } });
  await expect(without(page, "Агентов и сайты Anthropic и OpenAI")).toBeChecked();
  for (const name of ["Ничего", "Агентов", "Весь интернет"]) await expect(without(page, name)).toBeDisabled();
});
