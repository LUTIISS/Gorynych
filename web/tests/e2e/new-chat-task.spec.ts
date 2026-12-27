import type { Page } from "@playwright/test";
import { inTeam } from "../mock/from-above.ts";
import { expect, test } from "./setup.ts";
import { choose } from "./steps.ts";

// A chat that begins with a task of GitHub: it is chosen in the form, and it says by itself which project and which working copy it belongs to.

const HINTS = "Подсказки клавиш плохо видно в светлой теме";
const TURN = "Страница дёргается при повороте iPad";
const field = (page: Page) => page.getByRole("combobox", { name: "Задача", exact: true });
const project = (page: Page) => page.getByRole("combobox", { name: "Проект", exact: true });
const copy = (page: Page) => page.getByRole("combobox", { name: "Рабочая копия", exact: true });
const words = (page: Page) => page.getByRole("textbox", { name: "С чего начать" });
const list = (page: Page) => page.getByRole("listbox", { name: "Выбрать из GitHub" });

async function take(page: Page, title: string) {
  await field(page).click();
  await list(page).getByRole("option", { name: title }).click();
  await expect(list(page)).toHaveCount(0);
}

test("a task is found by its number, brings its project along, and gets a working copy of its own when the person wants one", async ({ page, core }) => {
  inTeam(core);
  await page.goto(`${core.url}/new?project=studio-site`);
  await expect(project(page)).toHaveText("studio-site");
  await field(page).click();
  await expect(list(page).getByRole("presentation").first()).toHaveText("На мне");
  await page.getByRole("combobox", { name: "Найти задачу" }).fill("22");
  await expect(list(page).getByRole("option")).toHaveCount(1);
  await list(page).getByRole("option", { name: HINTS }).click();

  await expect(field(page)).toContainText(`#22${HINTS}`);
  await expect(words(page)).toHaveValue(`Возьми задачу #22: ${HINTS}\nhttps://github.com/example/gorynych/issues/22`);
  await expect(project(page)).toHaveText("gorynych");
  // It has no copy yet, so it begins in the folder of the project, unless the person wants it apart.
  await expect(copy(page)).toHaveText("main");
  await choose(page, "Рабочая копия", "Новая копия");
  const branch = page.getByRole("textbox", { name: "Название ветки" });
  await expect(branch).toHaveValue("22-podskazki-klavish-ploho-vidno");
  await page.getByRole("checkbox", { name: "Для каждой задачи новая копия" }).check();
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(page).toHaveURL(/\/chat\//);
  expect(core.sent("POST /api/projects/gorynych/trees")[0]!.body).toEqual({ branch: "22-podskazki-klavish-ploho-vidno" });
  const { body } = core.sent("POST /api/chats")[0]!;
  expect(body).toMatchObject({ projectId: "gorynych", folder: expect.stringMatching(/-trees\/22-podskazki/) });

  // From now on every task has one, but for those that have theirs already.
  await page.goto(`${core.url}/new`);
  await take(page, TURN);
  await expect(copy(page)).toHaveText("ipad-turn");
  await expect(page.getByRole("textbox", { name: "Название ветки" })).toHaveCount(0);
});

test("a link to a task in the words brings its project along once, and the project that is chosen by hand afterwards stays", async ({ page, core }) => {
  inTeam(core);
  await page.goto(`${core.url}/new?project=studio-site`);
  await expect(project(page)).toHaveText("studio-site");
  await words(page).fill("Посмотри https://github.com/example/gorynych/issues/24");
  await expect(field(page)).toContainText(TURN);
  await expect(project(page)).toHaveText("gorynych");
  await expect(copy(page)).toHaveText("ipad-turn");
  await choose(page, "Проект", "studio-site");
  await expect(project(page)).toHaveText("studio-site");
  await words(page).press("End");
  await words(page).pressSequentially(" и почини");
  await page.waitForTimeout(1300);
  await page.reload();
  await expect(field(page)).toContainText(TURN);
  await expect(project(page)).toHaveText("studio-site");
});

test("without a task after all its words are gone, and what the person has written stays", async ({ page, core }) => {
  inTeam(core);
  await page.goto(`${core.url}/new?project=gorynych`);
  await take(page, HINTS);
  const taken = await words(page).inputValue();
  await words(page).fill(`${taken}\nСначала покажи, как это выглядит`);
  await take(page, TURN);
  await expect(words(page)).toHaveValue(/^Сначала покажи, как это выглядит\nВозьми задачу #24: /);
  await field(page).click();
  await page.getByRole("button", { name: "Без задачи" }).click();
  await expect(words(page)).toHaveValue("Сначала покажи, как это выглядит");
  await expect(field(page)).toHaveText("Выбрать из GitHub");
});

test("a new copy wants a name and says why it cannot be made, and whoever has nothing on GitHub sees no field for it", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await expect(project(page)).toHaveText("gorynych");
  await expect(field(page)).toHaveCount(0);
  inTeam(core);
  await page.reload();
  await choose(page, "Рабочая копия", "Новая копия");
  await words(page).fill("Собери список");
  await expect(page.getByText("Осталось назвать ветку новой копии")).toBeVisible();
  await expect(page.getByRole("button", { name: "Начать чат" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Название ветки" }).fill("limits-tabs");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(page.getByRole("alert")).toContainText("Ветка limits-tabs уже открыта в другой копии");
  expect(core.sent("POST /api/chats")).toHaveLength(0);
});
