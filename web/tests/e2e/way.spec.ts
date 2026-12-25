import type { Page } from "@playwright/test";
import { askedOthers } from "../mock/others.ts";
import { letIn, test, turn } from "./face-steps.ts";
import { isKept, pretendDisk } from "./phone-scenes.ts";
import { expect } from "./setup.ts";
import { lanes } from "./steps.ts";

const title = (page: Page, name: string) => page.getByRole("heading", { name });
const LONG = { timeout: 15_000 };

test("a phone asks others only while the Mac is missing, and then only whether they are there", async ({ page, context, core, phone }) => {
  const secrets = /cookie|gorynych|safari/i;
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  // A break that is over within a moment is nothing to ask about.
  core.dropStreams();
  await expect.poll(() => core.listeners).toBe(1);
  await page.waitForTimeout(1500);
  expect(await askedOthers(page)).toEqual([]);
  await core.stop();
  await expect(page.getByRole("button", { name: "Mac недоступен" })).toBeVisible(LONG);
  const asked = await askedOthers(page);
  expect([...new Set(asked.map(({ who }) => who))].toSorted()).toEqual(["internet", "tailscale"]);
  for (const { how } of asked) {
    expect(how).toMatchObject({ mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer" });
    expect(JSON.stringify(how)).not.toMatch(secrets);
  }
  // What was on the page stays, and the reason goes with the break.
  await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  await core.wakeUp();
  await expect(page.getByRole("button", { name: "Mac недоступен" })).toHaveCount(0, LONG);
});

test("a press on the button is always seen, also when the refusal comes at once", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  await pretendDisk(page, core);
  await page.goto(`${core.phoneUrl}/`);
  await isKept(page);
  await core.stop();
  await page.goto(`${core.phoneUrl}/`);
  await expect(title(page, "Дорога до Mac обрывается сразу")).toBeVisible(LONG);
  const steps = page.getByRole("list", { name: "Что проверено" }).getByRole("listitem");
  await expect(steps).toHaveText([/^Интернет.* есть$/, "Tailscale отвечает", "Адрес Mac отказал сразу", /^Последний ответ Mac: \d\d:\d\d, он был на зарядке$/]);
  await page.getByRole("button", { name: "Попробовать сейчас" }).click();
  await expect(page.getByRole("button", { name: "Пробую" })).toBeVisible();
  await expect(steps.nth(2)).toHaveText("Стучусь в Mac");
  await expect(page.getByText(/^Проверено в \d\d:\d\d:\d\d$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Попробовать сейчас" })).toBeVisible();
  // The Mac wakes up, and nobody has to press anything.
  await core.wakeUp();
  await expect(page.getByRole("link", { name: /Порядок лимитов/ })).toBeVisible(LONG);
});

test("what a phone has written down goes to the Mac with the next connection, and there it stands beside what the Mac knows", async ({
  page,
  context,
  core,
  phone,
}) => {
  await letIn(context, core, phone);
  await pretendDisk(page, core);
  await page.goto(`${core.phoneUrl}/settings/devices`);
  await expect(page.getByText("iPad на кухне")).toBeVisible();
  await isKept(page);
  await core.stop();
  await expect(page.getByRole("button", { name: "Mac недоступен" })).toBeVisible(LONG);
  // The person gives up, and iOS closes the app.
  await turn(page, "hidden");
  await page.waitForTimeout(300);
  await page.goto("about:blank");
  await core.wakeUp();
  await page.goto(`${core.phoneUrl}/settings/devices`);
  const way = page.getByRole("region", { name: "Доступ снаружи" });
  await expect(way).toContainText(/iPhone: не получалось войти (в|с) \d\d:\d\d/, LONG);
  await expect(way).toContainText("Телефону отказывали сразу, а сам Mac перерыва у себя не заметил. Скорее всего, мешал VPN на телефоне");
  expect(core.misses).toHaveLength(1);
  // Had the Mac slept at that time, it would say so.
  const { from, to } = core.misses[0]!;
  core.pauses.pauses = [{ from: new Date(Date.parse(from) - 60_000).toISOString(), to, why: "asleep", load: 0 }];
  core.setOutside({ step: "open", address: "https://hq.example.com" });
  await expect(way).toContainText("Mac в это время спал");
});

test.describe("from the side of the Mac", () => {
  const ADDRESS = "https://gorynych.tail1a2b3c.ts.net";
  const block = (page: Page) => page.getByRole("region", { name: "Доступ снаружи" });
  const attempt = (page: Page) => page.getByRole("button", { name: "Проверить дорогу" });
  const checked = (page: Page) => page.getByRole("list", { name: "Что проверено" }).getByRole("listitem");

  test("one press goes through both doors as a phone would, and says what is good, what is not and what helps", async ({ page, core }) => {
    core.outside = { step: "open", address: ADDRESS, until: "2027-06-22T09:00:00Z" };
    await page.goto(`${core.url}/settings/devices`);
    const answer = core.hold("/api/outside/try");
    await attempt(page).click();
    await expect(block(page).getByRole("status").filter({ hasText: "Проверяю дорогу" })).toBeVisible();
    await expect(checked(page).last()).toHaveText("Телефон с приложением Tailscale: пробую");
    answer();
    await expect(block(page).getByRole("status").filter({ hasText: "Телефон войдёт" })).toBeVisible();
    await expect(checked(page)).toHaveText([
      "Интернет на Mac есть",
      "Mac на связи с Tailscale, посредник: Frankfurt",
      /^Вход в Tailscale действует до 22 июня/,
      "Телефон без приложения Tailscale: входит, ответ за 0,6 с",
      "Телефон с приложением Tailscale: входит, ответ за 0,1 с",
    ]);
    // As it was on 25 December, when nothing on the Mac could tell.
    core.trial.inner = { why: "refused" };
    await attempt(page).click();
    await expect(block(page)).toContainText("Телефон с приложением Tailscale не войдёт");
    await expect(block(page)).toContainText("Выключи на телефоне Tailscale, пока это не пройдёт.");
    await expect(checked(page).last()).toHaveText("Телефон с приложением Tailscale: адрес отказал");
    // Nobody is there to try.
    core.failures.push({ request: "/api/outside/try", how: "refuse", problem: "Доступ снаружи сейчас не открыт" });
    await attempt(page).click();
    await expect(block(page).getByRole("alert")).toHaveText("Не получилось. Доступ снаружи сейчас не открыт");
    await expect(checked(page)).toHaveCount(0);
  });

  test("when nobody comes by the code for a while, it says there what to do about it", async ({ page, core }) => {
    await page.clock.install();
    core.outside = { step: "open", address: ADDRESS };
    await page.goto(`${core.url}/settings/devices?open=device-link`);
    const link = page.getByRole("dialog", { name: "Подключить устройство" });
    await expect(link.getByRole("img", { name: /QR-код/ })).toBeVisible();
    await expect(link).not.toContainText("Не открывается?");
    await page.clock.fastForward(30_000);
    await expect(link).toContainText("Не открывается? Выключи на телефоне VPN на минуту");
    await attempt(page).click();
    await expect(link).toContainText("Телефон войдёт");
  });

  test("two weeks before the sign-in to Tailscale ends it says so, and how to have no end at all", async ({ page, core }) => {
    const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    core.outside = { step: "open", address: ADDRESS, until: inDays(15) };
    await page.goto(`${core.url}/settings/devices`);
    await expect(block(page).getByText(ADDRESS)).toBeVisible();
    await expect(block(page)).not.toContainText("Вход в Tailscale закончится");
    core.setOutside({ step: "open", address: ADDRESS, until: inDays(13) });
    await expect(block(page)).toContainText("Вход в Tailscale закончится");
    await expect(block(page).getByRole("link", { name: "Открыть страницу Tailscale" })).toHaveAttribute("href", /^https:\/\/login\.tailscale\.com\//);
    // The person has taken the end away there.
    core.setOutside({ step: "open", address: ADDRESS });
    await expect(block(page)).not.toContainText("Вход в Tailscale закончится");
  });

  test("whoever has not switched it on is told that the way comes back after a restart only when Gorynych opens at login", async ({ page, core }) => {
    core.outside = { step: "open", address: ADDRESS };
    core.app = { atLogin: false };
    await page.goto(`${core.url}/settings/devices`);
    const atLogin = block(page).getByRole("switch", { name: "Открывать Горыныча при входе в систему" });
    await atLogin.click();
    // It does not vanish from under the finger.
    await expect(atLogin).toBeChecked();
    expect(core.sent("PATCH /api/app")[0]!.body).toEqual({ atLogin: true });
    await page.reload();
    await expect(block(page).getByRole("switch", { name: "Не давать Mac засыпать" })).toBeVisible();
    await expect(atLogin).toHaveCount(0);
  });
});
