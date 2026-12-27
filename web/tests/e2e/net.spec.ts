import { expect, test } from "./setup.ts";
import { lanes, messageBox } from "./steps.ts";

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
  core.setNet({ cut: { since: SINCE, by: "person" } });
  await expect(last).toContainText("На паузе");
  // Its head in the list has lost its colour, where there is a list beside the chat.
  if (!isMobile) await expect(page.getByRole("navigation").locator("[data-doing=held]").first()).toBeVisible();
  core.setNet({});
  await expect(last).toContainText("Думает");
});

test("the keys pause everybody from anywhere, and the search knows it as a kill switch", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no such keys");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).click();
  await page.keyboard.press("Meta+Alt+Shift+KeyK");
  await expect.poll(() => core.sent("/net").at(-1)?.body).toEqual({ cut: true });
  await page.goto(`${core.url}/settings`);
  await page.getByRole("main").getByLabel("Найти настройку").first().fill("kill switch");
  await expect(page.getByRole("listbox", { name: "Найти настройку" }).getByRole("option").first()).toContainText("Kill switch");
});

test("the VPN is looked for first, and when it goes off the page says why everybody is paused", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/bounds#net`);
  const hold = page.getByRole("switch", { name: /Ставить агентов на паузу, если отключился VPN/ });
  await expect(hold).toContainText("Сейчас VPN выключен. Сначала включи его.");
  await hold.click();
  await expect(page.getByText("Сейчас VPN выключен. Включи его и попробуй ещё раз")).toBeVisible();
  await expect(hold).not.toBeChecked();

  core.sees = "whole";
  await page.reload();
  await expect(hold).toContainText("Сейчас VPN включён.");
  await hold.click();
  await expect(hold).toBeChecked();
  await expect(hold).toContainText("Работает. VPN включён.");

  core.setNet({ cut: { since: SINCE, by: "vpn" }, vpn: { kind: "whole", isThere: false } });
  const line = page.getByRole("status").filter({ hasText: "VPN отключился, агенты на паузе. Включится, и они продолжат сами." });
  await expect(line.getByRole("button", { name: "Продолжить без VPN" })).toBeVisible();
  await expect(hold).toContainText("VPN отключился, агенты на паузе.");
  core.setNet({ vpn: { kind: "whole", isThere: true } });
  await expect(line).toHaveCount(0);
});
