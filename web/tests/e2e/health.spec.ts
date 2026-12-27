import type { Page } from "@playwright/test";
import { letIn, test } from "./face-steps.ts";
import { expect, isWide } from "./setup.ts";

const health = (page: Page) => page.getByRole("region", { name: "Состояние", exact: true });
const verdict = (page: Page) => health(page).getByRole("status").filter({ hasText: "Горыныч открыт" });
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

test("whoever only wants to know whether all is well reads one line, and finds who works and what lies there", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/state`);
  await expect(verdict(page)).toContainText("Всё в порядке");
  await expect(verdict(page)).toContainText(/Работа(ет|ют) \d агент/);
  await expect(verdict(page)).toContainText("Горыныч открыт 4 ч 12 мин.");
  const [chat] = core.state.chats.filter(({ members }) => members.some(({ state }) => state === "working"));
  await expect(health(page).getByRole("link", { name: chat!.title }).first()).toHaveAttribute("href", `/chat/${chat!.id}`);
  await expect(health(page).getByText(/^Свободно/)).toHaveText("Свободно12,4 ГБ");
  await expect(health(page)).toContainText("За неделю ничего не сломалось.");
  // The numbers are there for whoever asks for them.
  await expect(health(page).getByRole("table")).toBeHidden();
  await health(page).getByText("Подробнее").click();
  await expect(health(page).getByRole("row", { name: /^Горыныч 48 МБ/ })).toBeVisible();
});

test("nothing is asked of the Mac until somebody comes to that page, and the list says already when something is wrong", async ({ page, core }) => {
  core.setRoom({ left: 1_400_000_000, waiting: 0 });
  // On a phone the list is a page of its own.
  await page.goto(`${core.url}/settings${isWide(page.viewportSize()?.width) ? "/look" : ""}`);
  await page.getByRole("link", { name: "На диске осталось 1,4 ГБ" }).waitFor();
  await page.waitForTimeout(300);
  expect(core.sent("GET /api/health")).toHaveLength(0);
  await page.getByRole("link", { name: "На диске осталось 1,4 ГБ" }).click();
  await expect(verdict(page)).toContainText("Есть на что взглянуть");
  await expect(page).toHaveURL(/\/settings\/state$/);
});

test("programs that only wait are let go with a press, and the agents stay in their chats", async ({ page, core }) => {
  const { id, members } = core.chat("safari");
  for (const [place, member] of members.entries()) core.itself.rest(id, member.id, 4 + place * 5);
  core.itself.isTight = true;
  await page.goto(`${core.url}/settings/state`);
  await expect(verdict(page)).toContainText("Есть на что взглянуть");
  await expect(health(page)).toContainText("Mac не хватает памяти");
  await expect(health(page)).toContainText("Отдыхают 2, держат 580 МБ");
  await health(page).getByRole("button", { name: "Освободить сейчас" }).click();
  await expect(verdict(page)).toContainText("Всё в порядке");
  await expect(health(page).getByText("Отдыхают")).toHaveCount(0);
  expect(core.sent("POST /api/health/free")[0]!.body).toEqual({ what: "memory" });
});

test("somebody who has been silent for long is stopped from here, a server that was left as well", async ({ page, core }) => {
  const member = core.member(core.chat("video").members[0]!.id);
  core.itself.silent.set(member.id, ago(14));
  core.leaveRunning("safari", "npm run dev", [5173]);
  await page.goto(`${core.url}/settings/state`);
  await expect(health(page)).toContainText("Claude молчит 14 мин");
  await health(page).getByRole("button", { name: "Остановить Claude" }).click();
  await expect(verdict(page)).toContainText("Всё в порядке");
  await health(page).getByRole("button", { name: "Остановить npm run dev" }).click();
  await expect(health(page).getByText("npm run dev, без агента")).toHaveCount(0);
});

test("room is made with what comes back by itself, and a no is said in words", async ({ page, core }) => {
  core.setRoom({ left: 1_400_000_000, waiting: 0 });
  core.failures.push({ request: "POST /api/health/free", how: "refuse", problem: "Папка занята." });
  await page.goto(`${core.url}/settings/state`);
  await expect(health(page)).toContainText("На диске осталось 1,4 ГБ");
  const make = health(page).getByRole("button", { name: "Освободить 186 МБ" });
  await make.first().click();
  await expect(page.getByText("Не получилось. Папка занята.")).toBeVisible();
  await make.first().click();
  await expect(make).toHaveCount(0);
  await expect(health(page).getByText("Страницы открытых файлов")).toHaveCount(0);
});

test("what went wrong in a week is told once for all the times, and the report of the Mac can be copied", async ({ page, core, context }) => {
  const { id, members } = core.chat("safari");
  core.itself.hadABadWeek(id, members[0]!.id);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await page.goto(`${core.url}/settings/state`);
  const troubles = health(page).getByRole("listitem");
  await expect(troubles.filter({ hasText: "Горыныч неожиданно закрылся" })).toBeVisible();
  await expect(troubles.filter({ hasText: "Нет связи с сервером Anthropic" })).toContainText("3 раза");
  // What is copied is caught where it goes to the clipboard, which not every browser lets a test read.
  await page.evaluate(() => {
    const write = (words: string) => Promise.resolve(void ((window as any).copied = words));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } });
  });
  await health(page).getByRole("button", { name: "Скопировать отчёт" }).click();
  await expect(health(page).getByRole("button", { name: "Скопировано" })).toBeVisible();
  expect(await page.evaluate(() => (window as any).copied as string)).toBe(core.itself.report);
  await expect(health(page).getByRole("link", { name: "Открыть простую страницу" })).toHaveAttribute("href", "/state");
  // It can be read before anybody sends it, and a model says in plain words what is the matter.
  await health(page).getByRole("button", { name: "Отчёт и последние шаги" }).click();
  await expect(health(page).getByRole("region", { name: "Отчёт и последние шаги" })).toContainText("Gorynych 0.13.0");
  await health(page).getByRole("button", { name: "Объяснить простыми словами" }).click();
  await expect(health(page).getByRole("region", { name: "Объяснение" })).toContainText("Сейчас всё в порядке");
});

test("where something waits for this Mac, it is asked once whether the app opens with it", async ({ page, core }) => {
  core.app = { atLogin: false, notices: true };
  core.outside = { step: "open", address: "https://gorynych.tail1a2b3c.ts.net" };
  await page.goto(`${core.url}/settings/state`);
  const row = health(page).getByText("После перезагрузки Mac Горыныч сам не откроется");
  await expect(row).toBeVisible();
  await health(page).getByRole("button", { name: "Открывать вместе с Mac" }).click();
  await expect(verdict(page)).toContainText("Всё в порядке");
  expect(core.app.atLogin).toBe(true);

  core.app = { atLogin: false, notices: true };
  await page.reload();
  await health(page).getByRole("button", { name: "Не надо" }).click();
  await expect(row).toHaveCount(0);
  await expect.poll(() => core.state.settings.askAtLogin).toBe(false);
});

test("a phone sees all of it and says where one can act", async ({ page, context, core, phone }) => {
  const { id, members } = core.chat("safari");
  core.itself.rest(id, members[0]!.id, 6);
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings/state`);
  await expect(verdict(page)).toContainText("Всё в порядке");
  await expect(health(page)).toContainText("Отдыхает 1, держит 290 МБ");
  await expect(health(page)).toContainText("Освободить память и место можно только на самом Mac.");
  await expect(health(page).getByRole("button", { name: /^(Освободить|Остановить)/ })).toHaveCount(0);
});

test("a Mac that does not answer is asked again with a press", async ({ page, core }) => {
  core.failures.push({ request: "GET /api/health", how: "refuse", problem: "Программы не посчитались." });
  await page.goto(`${core.url}/settings/state`);
  await expect(health(page).getByRole("alert")).toContainText("Программы не посчитались.");
  await health(page).getByRole("button", { name: "Повторить" }).click();
  await expect(verdict(page)).toBeVisible();
});
