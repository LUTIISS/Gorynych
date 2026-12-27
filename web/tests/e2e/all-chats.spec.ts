import type { Locator, Page } from "@playwright/test";
import { busy } from "../mock/world.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, chip, chips, filter, lanes, messageBox, openFilters } from "./steps.ts";

const main = (page: Page) => page.getByRole("main");
const tab = (page: Page, name: RegExp) => main(page).getByRole("tab", { name });
/** The chats of the page, not of the sidebar. */
const rows = (page: Page) => main(page).locator("[data-chat]");
const row = (page: Page, title: string) => rows(page).filter({ hasText: title });
const notice = (page: Page, words: string) => page.getByRole("status").filter({ hasText: words });

/** The same menu, behind the dots and behind a right click. */
async function act(page: Page, on: Locator, action: string, how: "dots" | "right click" = "dots") {
  if (how === "dots") {
    await on.hover();
    await on.getByRole("button", { name: /^Действия/ }).click();
  } else {
    await on.getByRole("link").click({ button: "right" });
  }
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

test("chats are filtered by project, subscription, state and title, and a link keeps the choice", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chats`);
  await expect(rows(page)).toHaveCount(5);
  await expect(tab(page, /^Чаты/)).toHaveText("Чаты5");
  await expect(chips(page)).toHaveCount(0);

  await filter(page, "В работе");
  await expect(rows(page)).toHaveText([/Загрузка видео/]);
  await filter(page, "Нужен я");
  await expect(rows(page)).toHaveText([/Порядок лимитов/]);
  await filter(page, "Свободные");
  await expect(rows(page)).toHaveText([/Подложка/, /Уведомление/, /Тексты/]);
  await filter(page, "Antigravity Основная");
  await expect(rows(page)).toHaveText([/Уведомление/, /Тексты/]);
  await filter(page, "studio-site");
  await expect(rows(page)).toHaveText([/Тексты/]);
  await expect(chips(page)).toHaveText(["Свободные", "Antigravity Основная", "studio-site", "Сбросить"]);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
    state: "free",
    account: "antigravity/own",
    project: "studio-site",
  });

  await page.reload();
  await expect(rows(page)).toHaveText([/Тексты/]);
  if (isMobile) {
    // There the field comes with the choices, and what was typed stands among them.
    await expect(page.getByRole("searchbox")).toHaveCount(0);
    await openFilters(page);
    await page.getByRole("searchbox").fill("ракета");
    await page.keyboard.press("Enter");
    await expect(chip(page, "«ракета»")).toBeVisible();
  } else await main(page).getByRole("searchbox").fill("ракета");
  await expect(main(page).getByText("Ничего не подошло")).toBeVisible();
  await expect(page).toHaveURL(/q=/);
  // What is not in a title may have been said.
  await main(page).getByRole("button", { name: "Искать в переписке" }).click();
  await expect(page.getByRole("dialog", { name: "Поиск" }).getByRole("combobox")).toHaveValue("ракета");
  await page.keyboard.press("Escape");
  await main(page).getByRole("button", { name: "Сбросить" }).first().click();
  await expect(rows(page)).toHaveCount(5);
  await expect.poll(() => new URL(page.url()).search).toBe("");
});

test("on a narrow phone who waits is read to the end, whatever the name of the project", async ({ page, core }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  core.state.settings = { text: "large" };
  core.state.projects[0]!.name = "gorynych-with-a-name-that-nobody-shortened";
  await page.goto(`${core.url}/chats`);
  const waits = row(page, "Порядок лимитов").getByText("Codex ждёт ответа").last();
  await expect(waits).toBeVisible();
  expect(await waits.evaluate((one) => one.scrollWidth - one.clientWidth)).toBeLessThanOrEqual(0);
});

test("the page of chats says what is going on in each, and folds its projects", async ({ page, core }) => {
  await page.goto(`${core.url}/chats`);
  const marks = rows(page).locator("[data-status]");
  await expect(marks).toHaveCount(5);
  expect(await marks.evaluateAll((all) => all.map((one) => one.getAttribute("data-status")))).toEqual([
    "waits",
    "quiet",
    "works",
    "failed",
    "unread",
  ]);
  await expect(row(page, "Уведомление после").getByRole("link")).toHaveAccessibleName(/Не закончил, ты ещё не смотрел/);
  await main(page).getByRole("button", { name: "Чаты: video-editor" }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(main(page).getByRole("link", { name: /^video-editor/ })).toHaveAccessibleName("video-editor внутри есть ошибка 2 чата");
  // What was looked for is found, also where it is folded away.
  await page.goto(`${core.url}/chats?state=working`);
  await expect(rows(page)).toHaveText([/Загрузка видео/]);
});

test("what narrows a long list stays over it with the name of the project, and another choice begins at its top", async ({ page, core }) => {
  busy(core);
  await page.goto(`${core.url}/chats`);
  await expect(rows(page).first()).toBeVisible();
  const view = main(page).locator(".scroller");
  const top = () => view.evaluate((box) => box.scrollTop);
  await view.evaluate((box) => (box.scrollTop = 700));
  await expect(tab(page, /^Чаты/)).toBeInViewport({ ratio: 1 });
  /** What is seen right under the tabs and the filter, and what of the page lies there at all. */
  const under = () =>
    view.evaluate((box) => {
      const head = box.querySelector("[role=tablist]")!.closest(".sticky")!.getBoundingClientRect();
      const seen = document.elementFromPoint(head.x + 60, head.bottom + 12)!;
      return { name: seen.closest("section")?.querySelector("h2")?.textContent, isName: seen.closest("h2") !== null };
    });
  const { name, isName } = await under();
  expect(isName, `the name of ${name} stands under the filter`).toBe(true);

  // Whoever goes up with the keys sees the row they come to.
  const hidden = await rows(page).evaluateAll((all) => all.findIndex((one) => one.getBoundingClientRect().bottom > 0));
  await rows(page).nth(hidden).getByRole("link").focus();
  const row = await boxOf(rows(page).nth(hidden));
  const stuck = await view.evaluate((box) => {
    const head = box.querySelector("[role=tablist]")!.closest(".sticky")!.getBoundingClientRect();
    return head.bottom + box.querySelector("section h2")!.parentElement!.offsetHeight;
  });
  expect(row.y).toBeGreaterThanOrEqual(stuck - 1);

  await view.evaluate((box) => (box.scrollTop = 700));
  await filter(page, "Свободные");
  await expect.poll(top).toBe(0);
});

test("the list is where it was after a chat has been looked at", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "on a wide screen the list stays next to the chat");
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto(`${core.url}/chats?project=video-editor&state=free`);
  await page.getByRole("link", { name: /Уведомление после/ }).click();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page).toHaveURL(`${core.url}/chats?project=video-editor&state=free`);

  await page.goto(`${core.url}/chats`);
  const list = main(page).locator(".scroller");
  await list.evaluate((view) => view.scrollTo(0, 150));
  await page.getByRole("link", { name: /Загрузка видео/ }).click();
  await expect(messageBox(page)).toBeVisible();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect.poll(() => list.evaluate((view) => view.scrollTop)).toBe(150);
});

test("a chat is renamed, archived and brought back from its row", async ({ page, core, viewport }) => {
  const wide = isWide(viewport?.width);
  await page.goto(`${core.url}/chats`);
  await act(page, row(page, "Уведомление после"), "Переименовать");
  const dialog = page.getByRole("dialog", { name: "Переименовать чат" });
  await expect(dialog.getByLabel("Название чата")).toHaveValue("Уведомление после копирования ссылки");
  await dialog.getByLabel("Название чата").fill("Ссылка скопирована");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, "Ссылка скопирована")).toBeVisible();

  await act(page, row(page, "Ссылка скопирована"), "В архив", wide ? "right click" : "dots");
  await expect(row(page, "Ссылка скопирована")).toHaveCount(0);
  await expect(tab(page, /^Архив/)).toHaveText("Архив2");
  await notice(page, "«Ссылка скопирована» в архиве").getByRole("button", { name: "Вернуть" }).click();
  await expect(row(page, "Ссылка скопирована")).toBeVisible();
  await expect(notice(page, "в архиве")).toHaveCount(0);

  if (wide) {
    // The archive has left the sidebar, and the way to it has stayed there.
    const sidebar = page.getByRole("complementary");
    await expect(sidebar.getByRole("link", { name: /Перенос со старого/ })).toHaveCount(0);
    await sidebar.getByRole("link", { name: /^Архив/ }).click();
  } else {
    await tab(page, /^Архив/).click();
  }
  await expect(page).toHaveURL(/tab=archive/);
  await expect(rows(page)).toHaveText([/Перенос со старого/]);
  await act(page, rows(page), "Вернуть из архива");
  await expect(main(page).getByText("В архиве пусто")).toBeVisible();
  expect(core.chat("old").archived).toBe(false);
});

test("a free chat goes to the trash at once and can be taken back, there and in the chat itself", async ({ page, core }) => {
  await page.goto(`${core.url}/chats`);
  await act(page, row(page, "Уведомление после"), "Удалить");
  await expect(row(page, "Уведомление после")).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  // Nothing was done with the keyboard, so no other chat may look as if it had been chosen.
  await page.waitForTimeout(200);
  await expect(page.locator("[data-chat] :focus-visible")).toHaveCount(0);
  await notice(page, "«Уведомление после копирования ссылки» в корзине").getByRole("button", { name: "Вернуть" }).click();
  await expect(row(page, "Уведомление после")).toBeVisible();

  // Open while it is thrown out, maybe on another device.
  await row(page, "Уведомление после").getByRole("link").click();
  await messageBox(page).fill("Недописанное");
  core.chat("toast").deletedAt = new Date().toISOString();
  core.pushChat("toast");
  await expect(page.getByText("Чат в корзине. Сотрётся через 30 дней.")).toBeVisible();
  await expect(messageBox(page)).toHaveCount(0);
  await expect(lanes(page, "Codex").first()).toContainText("появляется на две секунды");
  await main(page).getByRole("button", { name: "Вернуть" }).click();
  await expect(messageBox(page)).toHaveValue("Недописанное");
  expect(core.chat("toast").deletedAt).toBeUndefined();

  core.state.chats = core.state.chats.filter(({ id }) => id !== "toast");
  core.push({ type: "chat_gone", id: "toast" });
  await expect(page.getByRole("heading", { level: 1, name: "Такого чата нет" })).toBeVisible();
});

test("whoever has deleted a chat finds the way to it: from the notice, from the list and by its words", async ({ page, core, viewport }) => {
  await page.goto(`${core.url}/chats`);
  await act(page, row(page, "Уведомление после"), "Удалить");
  await notice(page, "в корзине").getByRole("button", { name: "Открыть корзину" }).click();
  await expect(tab(page, /^Корзина/)).toHaveAttribute("aria-selected", "true");
  await expect(row(page, "Уведомление после")).toContainText("Сотрётся через 30 дней");
  if (isWide(viewport?.width)) {
    await page.goto(`${core.url}/chat/safari`);
    await page.getByRole("complementary").getByRole("link", { name: /^Корзина/ }).click();
    await expect(row(page, "Уведомление после")).toBeVisible();
  }
  await page.goto(`${core.url}/chats?open=search`);
  const found = page.getByRole("dialog", { name: "Поиск" });
  await found.getByRole("combobox").fill("копирования ссылки");
  await expect(found.getByRole("group", { name: "Чаты" }).getByRole("option")).toContainText(["в корзине"]);
});

test("a chat at work can be stopped from the list, without opening it", async ({ page, core }) => {
  await page.goto(`${core.url}/chats`);
  await act(page, row(page, "Загрузка видео"), "Остановить чат");
  await expect.poll(() => core.member(core.actor("video").id).state).toBe("idle");
  await row(page, "Загрузка видео").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Удалить" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Остановить чат" })).toHaveCount(0);
});

test("a chat with somebody at work is thrown out only after a question, and they are stopped", async ({ page, core }) => {
  await page.goto(`${core.url}/chats`);
  await act(page, row(page, "Загрузка видео"), "Удалить");
  const question = page.getByRole("alertdialog", { name: "Удалить «Загрузка видео обрывается на 90%»?" });
  await expect(question).toContainText("Claude ещё работает в этом чате и остановится.");
  await question.getByRole("button", { name: "Отмена" }).click();
  await expect(question).toHaveCount(0);
  expect(core.sent("PATCH /api/chats")).toHaveLength(0);
  expect(core.actor("video").core.member(core.actor("video").id).state).toBe("working");

  await act(page, row(page, "Загрузка видео"), "Удалить");
  core.failures.push({ request: "PATCH /api/chats/video", how: "refuse", problem: "Не сейчас." });
  await question.getByRole("button", { name: "Остановить и удалить" }).click();
  await expect(page.getByText("Не получилось. Не сейчас.")).toBeVisible();
  await expect(row(page, "Загрузка видео")).toBeVisible();
  await act(page, row(page, "Загрузка видео"), "Удалить");
  await question.getByRole("button", { name: "Остановить и удалить" }).click();
  await expect(row(page, "Загрузка видео")).toHaveCount(0);
  await expect.poll(() => core.member(core.actor("video").id).state).toBe("idle");
});

test("the trash says when each chat will be erased, and erasing asks first", async ({ page, core }) => {
  await page.goto(`${core.url}/chats`);
  await act(page, row(page, "Уведомление после"), "Удалить");
  await act(page, row(page, "Тексты для трёх"), "Удалить");
  await tab(page, /^Корзина/).click();
  await expect(tab(page, /^Корзина/)).toHaveText("Корзина3");
  await expect(row(page, "Черновик письма")).toContainText("Сотрётся через 28 дней");
  await expect(row(page, "Уведомление после")).toContainText("Сотрётся через 30 дней");

  await row(page, "Тексты для трёх").getByRole("button", { name: "Вернуть" }).click();
  await expect(row(page, "Тексты для трёх")).toHaveCount(0);

  await row(page, "Черновик письма").getByRole("button", { name: "Стереть" }).click();
  const erase = page.getByRole("alertdialog", { name: "Стереть «Черновик письма для студии» навсегда?" });
  await expect(erase).toContainText("Программы хранят историю разговора у себя");
  await erase.getByRole("button", { name: "Стереть" }).click();
  await expect(erase).toHaveCount(0);
  await expect(row(page, "Черновик письма")).toHaveCount(0);

  await main(page).getByRole("button", { name: "Очистить корзину" }).click();
  const empty = page.getByRole("alertdialog", { name: "Очистить корзину?" });
  await expect(empty).toContainText("1 чат сотрётся навсегда. Программы хранят историю разговоров у себя");
  await empty.getByRole("button", { name: "Очистить" }).click();
  await expect(main(page).getByText("Корзина пуста")).toBeVisible();
  expect(core.state.chats.map(({ id }) => id)).toEqual(["safari", "order", "video", "cases", "old"]);
});

test("the actions are there for a finger and for the keyboard, and the focus does not get lost", async ({
  page,
  core,
  isMobile,
}) => {
  await page.goto(`${core.url}/chats`);
  const back = ["Продолжить в терминале: Claude", "Продолжить в терминале: Codex"];
  const dots = row(page, "Подложка").getByRole("button", { name: /^Действия/ });
  if (isMobile) {
    await expect(dots).toHaveCSS("opacity", "1");
    const { width, height } = await boxOf(dots);
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    await dots.click();
    await expect(page.getByRole("menuitem")).toHaveText(["Переименовать", "Перенести в проект", "Закрепить", "По расписанию", "В архив", "Выбрать несколько", ...back, "Удалить"]);
    return;
  }
  await expect(dots).toHaveCSS("opacity", "0");
  await row(page, "Подложка").getByRole("link").focus();
  await page.keyboard.press("Tab");
  await expect(dots).toBeFocused();
  await expect(dots).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText([
    "В отдельном окне",
    "Переименовать",
    "Перенести в проект",
    "Закрепить",
    "По расписанию",
    "В архив",
    "Выбрать несколько",
    ...back,
    "Удалить",
  ]);
  await page.keyboard.press("Escape");
  await expect(dots).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem").first()).toBeFocused();
  for (const next of ["Переименовать", "Перенести в проект", "Закрепить", "По расписанию", "В архив"]) {
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: next })).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(row(page, "Подложка")).toHaveCount(0);
  await expect(row(page, "Загрузка видео").getByRole("link")).toBeFocused();
});
