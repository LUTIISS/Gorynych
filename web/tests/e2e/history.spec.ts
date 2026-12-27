import type { Page } from "@playwright/test";
import { fromAbove } from "../mock/from-above.ts";
import { longPast, numberOf } from "../mock/history.ts";
import { expect, isWide, test } from "./setup.ts";

const row = (page: Page, subject: string) => page.locator("main li").filter({ has: page.getByRole("button", { name: subject, exact: true }) });
const commit = (page: Page, subject: string) => page.locator("main").getByRole("button", { name: subject, exact: true });
/** On its first words: what stands in the middle of a row on a phone leads elsewhere. */
const press = (page: Page, subject: string) => commit(page, subject).click({ position: { x: 16, y: 14 } });

test("the history of a project shows its branches, its working copies and the chats that have made it", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych/history`);
  await expect(page.getByRole("heading", { level: 1, name: "История" })).toBeVisible();
  const days = page.locator("main section");
  await expect(days.first().getByRole("heading")).toBeVisible();

  // What nobody has committed yet stands above the commit that it goes on from.
  const all = page.locator("main ol > li");
  await expect(all.nth(0)).toContainText("Ещё не в коммитах: 3 файла");
  await expect(all.nth(1)).toContainText("Самый заполненный аккаунт стоит первым");
  await expect(all.nth(1)).toContainText("Ветка main. Папка проекта стоит здесь");
  await expect(all.nth(1)).toContainText("Ещё не на сервере");

  const tabs = row(page, "Подложку держит сама вкладка");
  await expect(tabs).toContainText("Рабочая копия: ~/Projects/gorynych-trees/limits-tabs");
  await expect(tabs.getByRole("link", { name: "Пул-реквест 31: Подложку держит сама вкладка" })).toBeVisible();
  await expect(tabs).not.toContainText("Ещё не на сервере");
  await expect(row(page, "Merge branch 'sidebar-width'")).toContainText("Ветка main на сервере");
  await expect(row(page, "Подсказки клавиш видно в обеих темах")).toContainText("Masha");
  await expect(row(page, "Версия 0.2.0")).toContainText("Метка v0.2.0");
  await expect(page.getByText("Здесь всё началось")).toBeVisible();

  // Each line of work has a column, and the main branch is the one at the left.
  const dot = async (subject: string) => Number(await row(page, subject).locator("svg circle").first().getAttribute("cx"));
  const [main, side] = [await dot("Самый заполненный аккаунт стоит первым"), await dot("Подложку держит сама вкладка")];
  expect(side).toBeGreaterThan(main);
  expect(await dot("Merge branch 'sidebar-width'")).toBe(main);

  await tabs.getByRole("link", { name: "Подложка вкладки растягивается в Safari" }).click();
  await expect(page).toHaveURL(/\/chat\/safari$/);
});

test("a press on a commit opens what it has changed, and the address keeps it", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych/history`);
  const title = commit(page, "Подложку держит сама вкладка");
  await press(page, "Подложку держит сама вкладка");
  await expect(title).toHaveAttribute("aria-expanded", "true");
  await expect(page).toHaveURL(new RegExp(`at=${numberOf("carries")}`));
  const details = page.getByRole("region", { name: "Что изменилось", exact: true });
  await expect(details).toContainText("Safari растягивал общую подложку на всю страницу");
  await expect(details.getByRole("link", { name: "На GitHub" })).toHaveAttribute("href", `https://github.com/example/gorynych/commit/${numberOf("carries")}`);
  await expect(details.getByRole("list", { name: "3 файла" }).getByRole("listitem")).toHaveCount(3);

  await details.getByRole("button", { name: /limits-panel\.tsx/ }).click();
  const change = details.getByRole("region", { name: "Что изменилось в web/src/shell/limits-panel.tsx" });
  await expect(change.locator("del").first()).toContainText("motion.span");
  await expect(change.locator("ins").first()).toContainText("isChosen");

  await page.reload();
  await expect(details).toContainText("Safari растягивал общую подложку на всю страницу");
  await details.getByRole("button", { name: "Спросить агента" }).click();
  await expect(page).toHaveURL(/\/new\?project=gorynych/);
  await expect(page.getByRole("textbox").first()).toHaveValue(/Объясни простыми словами, что изменил коммит [0-9a-f]{7} «Подложку держит сама вкладка» и зачем\./);

  await page.goBack();
  await press(page, "Подложку держит сама вкладка");
  await expect(details).toBeHidden();
  await expect(page).toHaveURL(/\/history$/);
});

test("a commit that is only here does not lead to GitHub, and a picture has no lines to show", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych/history?at=${numberOf("order").slice(0, 7)}`);
  const details = page.getByRole("region", { name: "Что изменилось", exact: true });
  await expect(details.getByRole("listitem")).toHaveCount(2);
  await expect(details.getByRole("link", { name: "На GitHub" })).toBeHidden();
  await press(page, "Значок в строке меню показывает, кто работает");
  await details.getByRole("button", { name: /menu\.png/ }).click();
  await expect(details).toContainText("В этом файле нет строк, которые можно показать.");
});

test("branches that are only on the server come with a press", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych/history`);
  await expect(commit(page, "Самый заполненный аккаунт стоит первым")).toBeVisible();
  await expect(commit(page, "Карточки двигаются пальцем")).toBeHidden();
  await page.getByRole("radio", { name: "Все ветки" }).check();
  await expect(row(page, "Карточки двигаются пальцем")).toContainText("Ветка board на сервере");
  await expect(row(page, "Карточки двигаются пальцем").getByRole("link", { name: /Пул-реквест 27/ })).toBeVisible();
  await expect(page).toHaveURL(/history\?all=1$/);
});

test("whoever comes for an old commit is led to it, however far back it lies", async ({ page, core }) => {
  core.above.pasts.gorynych = longPast();
  await page.goto(`${core.url}/project/gorynych/history?at=${numberOf("long 205")}`);
  await expect(commit(page, "Шаг 35")).toBeInViewport();
  await expect(commit(page, "Шаг 35")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Здесь всё началось")).toBeAttached();
});

test("the rest of a long history comes with a press, and one that was rewritten is told of", async ({ page, core }) => {
  core.above.pasts.gorynych = longPast();
  await page.goto(`${core.url}/project/gorynych/history`);
  await expect(page.locator("main li[data-step]")).toHaveCount(100);
  await page.getByRole("button", { name: "Показать, что было раньше" }).click();
  await expect(page.locator("main li[data-step]")).toHaveCount(200);
  await page.getByRole("button", { name: "Показать, что было раньше" }).click();
  await expect(page.locator("main li[data-step]")).toHaveCount(240);
  await expect(page.getByText("Здесь всё началось")).toBeVisible();

  await page.goto(`${core.url}/project/gorynych/history?at=abcdef1234567`);
  await expect(page.getByText("Коммита abcdef1 в этих ветках нет. Возможно, его переписали.")).toBeVisible();
});

test("the arrows go from one commit to the next, and Enter opens it", async ({ page, core }) => {
  test.skip(!isWide(page.viewportSize()?.width), "there are no keys");
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych/history`);
  await commit(page, "Самый заполненный аккаунт стоит первым").focus();
  await page.keyboard.press("ArrowDown");
  await expect(commit(page, "Подложку держит сама вкладка")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(commit(page, "Подложку держит сама вкладка")).toHaveAttribute("aria-expanded", "true");
});

test("a project without git says so, and one that does not answer can be asked again", async ({ page, core }) => {
  await page.goto(`${core.url}/project/studio-site/history`);
  await expect(page.getByText("Коммитов здесь пока нет.")).toBeVisible();

  let isBroken = true;
  await page.route("**/api/projects/gorynych/history*", (route) => (isBroken ? route.fulfill({ status: 422, json: { problem: "git молчит" } }) : route.fallback()));
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych/history`);
  await expect(page.getByRole("alert")).toContainText("История не открылась. git молчит");
  isBroken = false;
  await page.getByRole("alert").getByRole("button", { name: "Повторить" }).click();
  await expect(commit(page, "Самый заполненный аккаунт стоит первым")).toBeVisible();
});

test("the last commits stand on the page of the project and beside a chat, and lead to the same place", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych`);
  const part = page.getByRole("region", { name: "История" });
  await expect(part.getByRole("listitem")).toHaveCount(8);
  await part.getByRole("link", { name: "У каждого аккаунта своя вкладка" }).click();
  await expect(commit(page, "У каждого аккаунта своя вкладка")).toHaveAttribute("aria-expanded", "true");
  if (!isWide(page.viewportSize()?.width)) return;

  core.state.settings.overview = { shown: true, face: "project" };
  await page.goto(`${core.url}/chat/safari`);
  const block = page.getByRole("region", { name: "История" });
  await expect(block.getByRole("listitem")).toHaveCount(5);
  await block.getByRole("link", { name: "Вся история" }).click();
  await expect(page).toHaveURL(/\/project\/gorynych\/history$/);
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("a time of the day with its AM or PM stands on one line, and the row stays as high as the others", async ({ page, core }) => {
    fromAbove(core);
    await page.goto(`${core.url}/project/gorynych/history`);
    await expect(commit(page, "Version 0.2.0")).toBeVisible();
    const times = await page.locator("main time").evaluateAll((all) =>
      all.map((one) => {
        const range = document.createRange();
        range.selectNodeContents(one);
        const box = one.getBoundingClientRect();
        return { said: one.textContent!, lines: range.getClientRects().length, isInside: one.scrollWidth <= Math.ceil(box.width) };
      }),
    );
    // The widest there is.
    await page.locator("main time").first().evaluate((one) => (one.textContent = "12:59\u202fPM"));
    const widest = await page.locator("main time").first().evaluate((one) => ({ high: one.getBoundingClientRect().height, line: Number.parseFloat(getComputedStyle(one).lineHeight), over: one.scrollWidth - one.clientWidth }));
    expect(times.filter(({ lines, isInside }) => lines > 1 || !isInside)).toEqual([]);
    expect(widest.high).toBeLessThan(widest.line * 1.5);
    expect(widest.over).toBeLessThanOrEqual(0);
  });
});
