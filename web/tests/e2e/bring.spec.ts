import type { Page } from "@playwright/test";
import { fromTerminal, manyTalks } from "../mock/from-terminal.ts";
import { letIn, test } from "./face-steps.ts";
import { expect, isWide } from "./setup.ts";
import { filterOption, openFilters } from "./steps.ts";

const main = (page: Page) => page.getByRole("main");
const add = (page: Page) => main(page).getByRole("button", { name: "Добавить все" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Добавить из терминала" });
const choice = (page: Page, name: string) => dialog(page).getByRole("radio", { name });
/** Over the list: how far it is, or how it has ended. */
const line = (page: Page) => main(page).getByRole("region", { name: "Добавить из терминала" });
const notice = (page: Page, words: string | RegExp) => page.locator("[data-notices]").filter({ hasText: words });
const wishes = (core: { sent(request: string): { body: any }[] }) => core.sent("POST /api/sessions/bring").map(({ body }) => body);

test.beforeEach(({ core }) => fromTerminal(core));

test("everything from the terminal is added at once, and what would come is said before", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await expect(main(page)).toContainText("Новых: 10");
  await add(page).click();
  const asked = dialog(page);
  await expect(asked).toContainText("Каждый разговор станет чатом с теми же словами и датами. В терминале всё останется как есть.");
  await expect(choice(page, "Все")).toBeChecked();
  await expect(choice(page, "Все")).toHaveAccessibleDescription(/^Все 7 папок, самый старый от \d+ \S+( 20\d\d г\.)? 10$/);
  await expect(asked).toContainText("Остальные лягут в архив, поиск их найдёт.");
  await expect(asked).toContainText("Claude Code стирает свои разговоры через месяц. Здесь они останутся.");
  expect(wishes(core)).toEqual([]);

  await asked.getByRole("button", { name: "Добавить 10" }).click();
  await expect(asked).toHaveCount(0);
  await expect(line(page)).toContainText("Добавлено 10 разговоров");
  await expect(line(page)).toContainText("Среди чатов 9, в архиве 1.");
  expect(wishes(core)).toEqual([{ mode: "auto" }]);
  // The list knows it, and there is nothing left to add.
  await expect(main(page).locator("[data-session]").filter({ hasText: "Уже здесь" })).toHaveCount(10);
  await expect(add(page)).toHaveCount(0);
  await line(page).getByRole("button", { name: "Понятно" }).click();
  await expect(line(page)).toHaveCount(0);

  await page.goto(`${core.url}/chats?tab=archive`);
  // Its folder is no project, and still one sees where it was.
  await expect(main(page).locator("[data-chat]").filter({ hasText: "Разложить старые снимки" })).toContainText("archive");
  await openFilters(page);
  await expect(filterOption(page, "recipes")).toBeVisible();
  await expect(filterOption(page, "archive")).toHaveCount(0);
});

test("from a phone far away the face is shown once more before everything is added", async ({ page, core, context, phone }) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/sessions`);
  await add(page).click();
  // New projects come along with them.
  core.pass(6);
  await dialog(page).getByRole("button", { name: "Добавить 10" }).click();
  await expect(line(page)).toContainText("Добавлено 10 разговоров");
  expect(phone.asked).toHaveLength(1);
  expect(wishes(core)).toHaveLength(2);
});

test("only the last month or only one project comes, when that is chosen", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await add(page).click();
  await choice(page, "За последний месяц").check();
  await expect(dialog(page).getByRole("button", { name: "Добавить 9" })).toBeVisible();
  await choice(page, "Один проект").check();
  // The one with the most comes first.
  await expect(dialog(page).getByRole("button", { name: "Добавить 3" })).toBeVisible();
  await dialog(page).getByRole("combobox", { name: "Какой проект" }).click();
  await expect(page.getByRole("option").first()).toHaveAccessibleName(/^gorynych/);
  await page.getByRole("option", { name: /recipes/ }).click();
  await dialog(page).getByRole("button", { name: "Добавить 2" }).click();
  await expect(line(page)).toContainText("Добавлено 2 разговора");
  await expect(line(page)).toContainText("Все стоят среди чатов.");
  expect(wishes(core)).toEqual([{ folder: "/Users/me/Projects/recipes", mode: "auto" }]);
  await line(page).getByRole("button", { name: "Понятно" }).click();
  await expect(main(page)).toContainText("Новых: 8");
});

test("it goes on while one is somewhere else, can be stopped, and goes on from there", async ({ page, core, viewport }) => {
  core.terminals.put(...manyTalks(40));
  core.terminals.pace = 80;
  await page.goto(`${core.url}/sessions`);
  await add(page).click();
  await dialog(page).getByRole("button", { name: "Добавить 50" }).click();
  await expect(line(page)).toContainText("Можно заниматься другим, это идёт само.");
  await expect(line(page).getByRole("progressbar")).toHaveAttribute("aria-valuemax", "50");
  await page.goto(isWide(viewport?.width) ? `${core.url}/settings` : `${core.url}/chats`);
  const row = page.getByRole("link", { name: /^Из терминала: \d+ из 50$/ });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(`${core.url}/sessions`);
  await line(page).getByRole("button", { name: "Остановить" }).click();
  await expect(line(page)).toContainText(/Остановлено: \d+ из 50/);
  const before = core.state.bringing!.added;
  expect(before).toBeLessThan(50);

  core.terminals.pace = 0;
  await line(page).getByRole("button", { name: "Продолжить" }).click();
  await expect(line(page)).toContainText("Добавлено 50 разговоров");
  const titles = core.state.chats.map(({ title }) => title).filter((title) => title.startsWith("Старый разговор"));
  expect(new Set(titles).size).toBe(titles.length);
  expect(wishes(core)).toEqual([{ mode: "auto" }, { mode: "auto" }]);
});

test("all of it is taken back together, and a chat that has gone on stays", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await add(page).click();
  await dialog(page).getByRole("button", { name: "Добавить 10" }).click();
  await expect(line(page)).toContainText("Добавлено 10 разговоров");
  const chat = core.state.chats.find(({ title }) => title === "Собрать меню для кофейни")!;
  core.sayTo(chat.id, "А десерты?", [chat.members[0]!.id]);

  await line(page).getByRole("button", { name: "Вернуть как было" }).click();
  const sure = page.getByRole("alertdialog", { name: "Вернуть как было?" });
  await expect(sure).toContainText("Чаты, где уже появилось новое, останутся. В терминале ничего не изменится.");
  const thrown = () => core.state.chats.filter(({ deletedAt }) => deletedAt).length;
  const before = thrown();
  await sure.getByRole("button", { name: "Убрать в корзину" }).click();
  await expect(notice(page, "В корзине 9 чатов, 1 остался: там есть новое")).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await expect(main(page)).toContainText("Новых: 9");
  expect(thrown() - before).toBe(9);
});

test("what could not be read is named, and can be tried once more", async ({ page, core }) => {
  core.terminals.broken = ["Цвет ссылок в подвале"];
  await page.goto(`${core.url}/sessions`);
  await add(page).click();
  await dialog(page).getByRole("button", { name: "Добавить 10" }).click();
  await expect(line(page)).toContainText("Добавлено 9 разговоров");
  await expect(line(page)).toContainText("1 не добавился. Последний: «Цвет ссылок в подвале»: файл не читается");
  core.terminals.broken = [];
  await line(page).getByRole("button", { name: "Попробовать ещё раз" }).click();
  await expect(line(page)).toContainText("Добавлен 1 разговор");
});

test("a Mac that says no is heard, and the choice stays", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await add(page).click();
  await choice(page, "За последний месяц").check();
  core.failures.push({ request: "POST /api/sessions/bring", how: "refuse", problem: "Разговоры уже добавляются" });
  await dialog(page).getByRole("button", { name: "Добавить 9" }).click();
  await expect(notice(page, "Не получилось. Разговоры уже добавляются")).toBeVisible();
  await expect(choice(page, "За последний месяц")).toBeChecked();
  await expect(dialog(page).getByRole("button", { name: "Добавить 9" })).toBeEnabled();
});

test("somebody who has just come is offered it once", async ({ page, core }) => {
  core.state.chats = [];
  core.copies.list = [];
  await page.goto(`${core.url}/new`);
  const offer = page.getByRole("heading", { name: "В терминале уже есть 10 разговоров" });
  await expect(offer).toBeVisible();
  await expect(main(page)).toContainText("В терминале всё останется как есть.");
  await main(page).getByRole("button", { name: "Выбрать" }).click();
  await expect(choice(page, "Все")).toBeChecked();
  await page.keyboard.press("Escape");
  await main(page).getByRole("button", { name: "Не сейчас" }).click();
  await expect(notice(page, "Это всегда можно сделать на странице «Из терминала»")).toBeVisible();
  await expect(offer).toHaveCount(0);
  await expect.poll(() => core.state.settings.bringOffered).toBe(true);
  await page.reload();
  await expect(main(page).getByRole("textbox").first()).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test("the first press of somebody who has just come can bring everything", async ({ page, core }) => {
  core.state.chats = [];
  core.copies.list = [];
  await page.goto(`${core.url}/chats`);
  await expect(page.getByRole("heading", { name: "В терминале уже есть 10 разговоров" })).toBeVisible();
  await add(page).click();
  await expect(main(page).locator("[data-chat]").filter({ hasText: "Собрать меню для кофейни" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "В терминале уже есть" })).toHaveCount(0);
  expect(wishes(core)).toEqual([{ mode: "auto" }]);
});

test("whoever has never worked in a terminal is not asked about it", async ({ page, core }) => {
  core.state.chats = [];
  core.copies.list = [];
  core.terminals.talks.length = 0;
  await page.goto(`${core.url}/new`);
  await expect.poll(() => core.sent("GET /api/sessions").length).toBeGreaterThan(0);
  await expect(main(page).getByRole("textbox").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "В терминале уже" })).toHaveCount(0);
});

test("new ones come by themselves once that is switched on, here or in the settings", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await add(page).click();
  const byThemselves = page.getByRole("switch", { name: "Новые добавлять автоматически" });
  await expect(byThemselves).not.toBeChecked();
  await byThemselves.click();
  await expect(byThemselves).toBeChecked();
  // The moment since when: what was there before stays where it is.
  await expect.poll(() => Date.now() - Date.parse(String(core.state.settings.bringNew))).toBeLessThan(60_000);

  await page.goto(`${core.url}/settings/terminal`);
  const section = page.getByRole("region", { name: "Разговоры из терминала" });
  await section.getByRole("switch").click();
  await expect.poll(() => core.state.settings.bringNew).toBeUndefined();
  await section.getByRole("button", { name: "Добавить все" }).click();
  await expect(dialog(page).getByRole("button", { name: "Добавить 10" })).toBeVisible();
});

test("with everything here the dialog says so, and a Mac that does not answer is asked again", async ({ page, core }) => {
  core.terminals.talks.length = 0;
  core.terminals.tell();
  core.failures.push({ request: "GET /api/sessions", how: "refuse", problem: "Диск не читается" });
  await page.goto(`${core.url}/settings?open=bring`);
  await expect(dialog(page).getByRole("alert")).toContainText("Диск не читается");
  await dialog(page).getByRole("button", { name: "Повторить" }).click();
  await expect(dialog(page)).toContainText("Разговоров в claude, codex и agy на этом Mac пока нет.");
  await page.goto(`${core.url}/sessions`);
  await expect(add(page)).toHaveCount(0);
});

test("a very long archive is shown in parts", async ({ page, core }) => {
  core.terminals.put(...manyTalks(420).map((talk) => ({ ...talk, isHomeless: true })));
  await page.goto(`${core.url}/sessions?open=bring`);
  await dialog(page).getByRole("button", { name: "Добавить 430" }).click();
  await expect(line(page)).toContainText("Добавлено 430 разговоров");
  await page.goto(`${core.url}/chats?tab=archive`);
  const rows = main(page).locator("[data-chat]");
  await expect(rows).toHaveCount(200);
  const more = main(page).getByRole("button", { name: /^Показать ещё/ });
  await more.click();
  await expect(rows).toHaveCount(400);
  await more.click();
  await expect(more).toHaveCount(0);
  expect(await rows.count()).toBeGreaterThan(420);
});
