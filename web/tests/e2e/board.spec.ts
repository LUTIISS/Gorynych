import type { Locator, Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromAbove } from "../mock/from-above.ts";
import { chat, crew, earlier } from "../mock/world.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, chip, chips, filter, lanes, openFilters, send } from "./steps.ts";

type Name = "Очередь" | "В работе" | "Нужен я" | "На проверке" | "Готово";

/** On a phone one column is seen at a time, and it is gone to by its name. */
async function column(page: Page, name: Name): Promise<Locator> {
  if (isWide(page.viewportSize()?.width)) return page.getByRole("region", { name: new RegExp(`^${name}, \\d+$`) });
  await page.getByRole("tab", { name }).click();
  // On its way it must not be touched: whoever does that stops it, as a finger would.
  const panel = page.getByRole("tabpanel", { name });
  await expect.poll(async () => Math.round((await boxOf(panel)).x)).toBe(0);
  return panel;
}
const cardsIn = async (page: Page, name: Name) => (await column(page, name)).getByRole("list", { name, exact: true }).getByRole("listitem");
/** The words that name a card. The link lies over all of it. */
const titles = (cards: Locator) => cards.locator("> p:first-child");
const linkOf = (page: Page, title: string | RegExp) => page.getByRole("group", { name: "Доска" }).getByRole("link", { name: title });
const cardOf = (page: Page, title: string) => page.locator("[data-card]").filter({ hasText: title });
const stageOf = (core: MockCore, id: string) => core.chat(id).stage?.split(" ")[0];

/** From the middle of the card to the middle of the column, as a hand does it. */
async function carry(page: Page, card: Locator, to: Locator) {
  const [from, target] = [await boxOf(card), await boxOf(to)];
  await page.mouse.move(from.x + 60, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 80, from.y + 30, { steps: 3 });
  await page.mouse.move(target.x + target.width / 2, target.y + Math.min(target.height / 2, 260), { steps: 6 });
}

test("every chat finds its column by itself, and moves on as things go on", async ({ page, core }) => {
  crew(core, true);
  await page.goto(`${core.url}/board`);
  await expect(titles(await cardsIn(page, "Нужен я"))).toHaveText(["Порядок лимитов в боковой панели"]);
  await expect(titles(await cardsIn(page, "В работе"))).toHaveText(["Экспорт отчёта в PDF", "Загрузка видео обрывается на 90%"]);
  await expect(titles(await cardsIn(page, "На проверке"))).toContainText(["Уведомление после копирования ссылки", "Тексты для трёх кейсов на сайт"]);
  await expect(titles(await cardsIn(page, "Готово"))).toHaveText(["Подложка вкладки растягивается в Safari"]);
  // The archive and the trash are no part of it.
  await expect(page.getByText("Перенос со старого оркестратора")).toHaveCount(0);

  // The author has ended, and the other one looks at the work.
  core.actor("crew", 0).say("Номера стоят внизу.");
  core.actor("crew", 0).finish();
  await expect(titles(await cardsIn(page, "На проверке"))).toHaveCount(3);
  await expect(titles(await cardsIn(page, "На проверке")).first()).toContainText("Экспорт отчёта в PDF");
  core.actor("video").finish();
  await expect(titles(await cardsIn(page, "На проверке"))).toHaveCount(4);
  await expect(await column(page, "В работе")).toContainText("Сейчас никто не работает.");
});

test("a card says who is there, what goes on, the branch and the number of the task", async ({ page, core }) => {
  fromAbove(core);
  core.chat("video").folder = "/Users/me/Projects/video-editor-trees/upload";
  await page.goto(`${core.url}/board`);
  const waits = (await cardsIn(page, "Нужен я")).first();
  await expect(waits).toContainText("Codex ждёт ответа");
  await expect(waits).toContainText("gorynych");
  await expect(waits).toContainText("#29");
  await expect(waits.locator("[data-status=waits]")).toBeVisible();
  const works = (await cardsIn(page, "В работе")).first();
  await expect(works).toContainText("Claude работает");
  await expect(works).toContainText("upload");
  await expect(works.locator("svg[data-busy]")).toHaveCount(1);
  core.actor("video").startTool({ id: "1", name: "Команда", title: "pnpm test upload" });
  await expect(works).toContainText("pnpm test upload");
  core.actor("video").endTool();
  core.actor("video").write("Первое.\n\n**Прокси** закрывает соединение");
  await expect(works).toContainText("Прокси закрывает соединение");
});

test("a chat that was seen is over, and one that has not ended well is still to be done", async ({ page, core }) => {
  await page.goto(`${core.url}/board`);
  await column(page, "На проверке");
  await linkOf(page, /^Уведомление после копирования ссылки\s+Не закончил/).click();
  await expect(page).toHaveURL(`${core.url}/chat/toast`);
  await expect.poll(() => core.chat("toast").unread).toBe(false);
  await page.goBack();
  const queue = await cardsIn(page, "Очередь");
  await expect(titles(queue)).toHaveText(["Уведомление после копирования ссылки"]);
  await expect(queue).toContainText("Не закончил");
});

test("a chat is put into another column from its menu, and new work takes it back", async ({ page, core }) => {
  await page.goto(`${core.url}/board`);
  const cards = await cardsIn(page, "Готово");
  await cards.first().getByRole("button", { name: /^Действия:/ }).click();
  await page.getByRole("menuitem", { name: "В очередь" }).click();
  await expect(titles(await cardsIn(page, "Очередь"))).toHaveText(["Подложка вкладки растягивается в Safari"]);
  await expect.poll(() => stageOf(core, "safari")).toBe("queue");
  const notice = page.getByRole("status").filter({ hasText: "теперь в колонке «Очередь»" });
  await notice.getByRole("button", { name: "Вернуть" }).click();
  await expect(titles(await cardsIn(page, "Готово"))).toHaveCount(1);
  expect(core.chat("safari").stage).toBeUndefined();
  await (await cardsIn(page, "Готово")).first().getByRole("button", { name: /^Действия:/ }).click();
  await page.getByRole("menuitem", { name: "В очередь" }).click();
  await expect.poll(() => stageOf(core, "safari")).toBe("queue");

  // Also when it was not this page that has begun: nobody has to take the stage back.
  core.sayTo("safari", "Прогони тесты", [core.actor("safari", 1).id]);
  await expect(titles(await cardsIn(page, "В работе"))).toHaveCount(2);
  core.actor("safari", 1).finish();
  await expect(titles(await cardsIn(page, "На проверке")).first()).toContainText("Подложка вкладки растягивается в Safari");

  // While somebody is at it, there is nothing to say about its place.
  await (await cardsIn(page, "Нужен я")).first().getByRole("button", { name: /^Действия:/ }).click();
  await expect(page.getByRole("menuitem", { name: "Переименовать" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "В готовое" })).toHaveCount(0);
});

test("a chat that the Mac does not move goes back with a word about it", async ({ page, core }) => {
  await page.goto(`${core.url}/board`);
  core.failures.push({ request: "PATCH /api/chats/safari", how: "refuse", problem: "Такого чата нет" });
  await (await cardsIn(page, "Готово")).first().getByRole("button", { name: /^Действия:/ }).click();
  await page.getByRole("menuitem", { name: "В очередь" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Не получилось. Такого чата нет" })).toBeVisible();
  await expect(titles(await cardsIn(page, "Готово"))).toHaveCount(1);
});

test("filters narrow the board and stay in the address", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/board`);
  await filter(page, "video-editor");
  await expect(page).toHaveURL(/project=video-editor/);
  await expect(titles(await cardsIn(page, "В работе"))).toHaveText(["Загрузка видео обрывается на 90%"]);
  await expect(await column(page, "Нужен я")).toContainText("Никто не ждёт ответа.");
  // With one project its name would only repeat itself.
  await expect((await cardsIn(page, "На проверке")).first()).not.toContainText("video-editor");
  await filter(page, "Codex Основная");
  await expect(await column(page, "В работе")).toContainText("Сейчас никто не работает.");
  const field = page.getByRole("searchbox", { name: "Чат или задача" });
  if (isMobile) await openFilters(page);
  await field.fill("копирования");
  if (isMobile) await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/q=/);

  await page.reload();
  if (isMobile) await expect(chip(page, "«копирования»")).toBeVisible();
  else await expect(field).toHaveValue("копирования");
  await expect(titles(await cardsIn(page, "На проверке"))).toHaveCount(1);
  await chip(page, "video-editor").click();
  await expect(page).not.toHaveURL(/project=/);
  await expect(chip(page, "Codex Основная")).toBeVisible();
});

test("tasks of GitHub that nobody has begun stand pale in the queue, and a press begins a chat", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/board`);
  const queue = await cardsIn(page, "Очередь");
  // Not those that have a chat or a pull request.
  await expect(titles(queue)).toHaveText([
    "Страница дёргается при повороте iPad",
    "Подсказки клавиш плохо видно в светлой теме",
    "Собрать тексты для первой страницы",
    "Экспорт переписки в Markdown",
  ]);
  await expect(queue.first()).toContainText("#24");
  await expect(chips(page)).toHaveCount(0);
  await filter(page, "Не показывать");
  await expect(await column(page, "Очередь")).toContainText("Здесь то, что ещё не начато или не закончено.");
  await expect.poll(() => core.state.settings.boardTasks).toBe(false);
  // They are not there because somebody wanted it so, and that is said.
  await chip(page, "Без задач GitHub").click();
  await (await cardsIn(page, "Очередь")).nth(2).getByRole("button", { name: /^Начать чат/ }).click();
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue(
    "Возьми задачу #12: Собрать тексты для первой страницы\nhttps://github.com/example/gorynych/issues/12",
  );
});

test("without a chat the board says what will be here", async ({ page, core }) => {
  core.state.chats = [];
  await page.goto(`${core.url}/board`);
  await expect(page.getByText("На доске пока пусто")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Новый чат" }).click();
  await expect(page).toHaveURL(`${core.url}/new`);
});

test("two hundred chats are no work", async ({ page, core }) => {
  const [claude, , codex] = core.state.accounts;
  for (let place = 0; place < 200; place += 1) {
    const one = chat(`many-${place}`, `Чат номер ${place}`, [claude!, codex!], {
      updatedAt: earlier((place + 20) * 60_000),
      outcome: "done",
    });
    if (place < 6) one.members[0]!.state = "working";
    core.state.chats.push(one);
  }
  await page.goto(`${core.url}/board`);
  await expect(titles(await cardsIn(page, "Готово"))).toHaveCount(195);
  // Six of them write at once, as fast as they can. The page has to stay free for the hand.
  const slowest = await page.evaluate(async () => {
    let worst = 0;
    let last = performance.now();
    for (let frame = 0; frame < 60; frame += 1) {
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
    }
    return worst;
  });
  for (let round = 0; round < 40; round += 1) {
    for (let place = 0; place < 6; place += 1) core.actor(`many-${place}`).write(`слово ${round} `);
  }
  const busiest = await page.evaluate(async () => {
    const long: number[] = [];
    const watch = new PerformanceObserver((list) => long.push(...list.getEntries().map(({ duration }) => duration)));
    if (PerformanceObserver.supportedEntryTypes.includes("longtask")) watch.observe({ entryTypes: ["longtask"] });
    await new Promise((resolve) => setTimeout(resolve, 600));
    return Math.max(0, ...long);
  });
  expect(slowest).toBeLessThan(400);
  expect(busiest).toBeLessThan(200);
});

test.describe("on a wide screen", () => {
  test.skip(({ isMobile }) => isMobile, "a finger moves cards from their menu");

  test("a card is carried to the queue or to what is over, and nowhere else", async ({ page, core }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    await page.goto(`${core.url}/board`);
    const card = cardOf(page, "Уведомление после копирования ссылки");
    await carry(page, card, await column(page, "Готово"));
    // The places for it are marked while it is in the hand.
    await expect(await column(page, "Готово")).toHaveCSS("outline-style", "dashed");
    await expect(await column(page, "В работе")).not.toHaveCSS("outline-style", "dashed");
    await page.mouse.up();
    await expect(titles(await cardsIn(page, "Готово"))).toHaveCount(2);
    await expect.poll(() => stageOf(core, "toast")).toBe("done");
    // It was carried, and not pressed. Neither is one that is let go where it was taken.
    const box = await boxOf(cardOf(page, "Тексты для трёх кейсов на сайт"));
    await page.mouse.move(box.x + 40, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + 90, box.y + 40, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    await expect(page).toHaveURL(`${core.url}/board`);

    // The other columns belong to what goes on in a chat.
    await carry(page, cardOf(page, "Тексты для трёх кейсов на сайт"), await column(page, "В работе"));
    await page.mouse.up();
    await expect(page.getByText("Сюда чат попадает сам.")).toBeVisible();
    await expect(titles(await cardsIn(page, "На проверке"))).toHaveCount(1);
    await carry(page, cardOf(page, "Порядок лимитов в боковой панели"), await column(page, "Готово"));
    await page.mouse.up();
    await expect(page.getByText("Пока в чате работают или ждут ответа, его место выбирается само.")).toBeVisible();
    expect(core.sent("PATCH /api/chats/")).toHaveLength(1);

    // Escape lets it go where it was.
    await carry(page, cardOf(page, "Тексты для трёх кейсов на сайт"), await column(page, "Готово"));
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(titles(await cardsIn(page, "Готово"))).toHaveCount(2);
    expect(core.sent("PATCH /api/chats/")).toHaveLength(1);
  });

  test("a task that is dropped into the work begins a new chat", async ({ page, core }) => {
    fromAbove(core);
    await page.setViewportSize({ width: 1500, height: 900 });
    await page.goto(`${core.url}/board`);
    await carry(page, cardOf(page, "Страница дёргается при повороте iPad"), await column(page, "В работе"));
    await page.mouse.up();
    await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue(/^Возьми задачу #24: Страница дёргается/);
    await expect(page.getByRole("combobox", { name: "Рабочая копия" })).toContainText("ipad-turn");
  });

  test("the arrows lead from card to card, and the space bar carries one", async ({ page, core }) => {
    await page.goto(`${core.url}/board`);
    const waits = linkOf(page, "Порядок лимитов в боковой панели");
    await expect(waits).toBeVisible();
    // One stop for Tab, however many cards there are.
    await expect(page.locator("[data-go][tabindex='0']")).toHaveCount(1);
    await waits.focus();
    await page.keyboard.press("ArrowRight");
    const review = (await cardsIn(page, "На проверке")).getByRole("link");
    await expect(review.nth(0)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(review.nth(1)).toBeFocused();

    const said = page.getByRole("group", { name: "Доска" }).getByRole("status");
    await page.keyboard.press(" ");
    await expect(said).toContainText("Взято:");
    await page.keyboard.press("ArrowRight");
    await expect(said).toHaveText("Колонка: Готово");
    await page.keyboard.press("Escape");
    await expect(said).toHaveText("Осталось на месте");
    await expect(review).toHaveCount(2);
    await page.keyboard.press(" ");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(said).toContainText("теперь в колонке «Готово»");
    await expect(review).toHaveCount(1);
    // The hand on the keyboard goes along with the card.
    await expect((await cardsIn(page, "Готово")).getByRole("link", { name: /^Тексты для трёх кейсов/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`${core.url}/chat/cases`);
  });

  test("with the Command key a chat opens in a window beside the board", async ({ page, core }) => {
    await page.goto(`${core.url}/board`);
    const opening = page.waitForEvent("popup");
    await linkOf(page, "Порядок лимитов в боковой панели").click({ modifiers: ["ControlOrMeta"] });
    const own = await opening;
    await expect(own).toHaveURL(`${core.url}/w/order`);
    await send(own, "Продолжай");
    await expect(lanes(own, "Claude").last()).toBeVisible();
    await expect(page).toHaveURL(`${core.url}/board`);
  });

  test("by project every project has a row, and its name leads to its page", async ({ page, core }) => {
    fromAbove(core);
    await page.goto(`${core.url}/board`);
    await filter(page, "По проектам");
    await expect(page).toHaveURL(/by=project/);
    const row = page.getByRole("region", { name: "video-editor" });
    await expect(titles(row.getByRole("listitem"))).toHaveText([/^Загрузка видео/, /^Уведомление после/]);
    await expect(row.getByRole("listitem").first()).not.toContainText("video-editor");
    await page.getByRole("region", { name: "gorynych" }).getByRole("link", { name: "gorynych", exact: true }).click();
    await expect(page).toHaveURL(`${core.url}/project/gorynych`);
  });

  test("back from a chat every column stands where it was", async ({ page, core }) => {
    const [claude] = core.state.accounts;
    for (let place = 0; place < 40; place += 1) {
      core.state.chats.push(chat(`many-${place}`, `Чат номер ${place}`, [claude!], { updatedAt: earlier((place + 20) * 60_000), outcome: "done" }));
    }
    await page.goto(`${core.url}/board?project=gorynych`);
    const cards = titles(await cardsIn(page, "Готово"));
    await cards.nth(30).scrollIntoViewIfNeeded();
    await expect(cards.nth(30)).toHaveText(/Чат номер/);
    const before = await boxOf(cards.nth(30));
    await linkOf(page, (await cards.nth(30).innerText()).trim()).click();
    await expect(page).toHaveURL(/\/chat\/many-/);
    await page.goBack();
    await expect(page).toHaveURL(/project=gorynych/);
    await expect.poll(async () => Math.abs((await boxOf(cards.nth(30))).y - before.y)).toBeLessThan(4);
  });
});

test.describe("on a phone", () => {
  test.skip(({ isMobile }) => !isMobile, "a wide screen shows all of them");

  test("the board has a place in the tab bar and opens where something waits for the person", async ({ page, core }) => {
    await page.goto(`${core.url}/chats`);
    await page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "Доска" }).click();
    await expect(page.getByRole("tab", { name: "Нужен я" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Нужен я" })).toContainText("Порядок лимитов");
    // The others are there and not in the way.
    await expect(page.locator("[role=tabpanel]:not([inert])")).toHaveCount(1);
  });

  test("the next column comes with a swipe, and the way back leads to the same one", async ({ page, core }) => {
    await page.goto(`${core.url}/board`);
    await expect(page.getByRole("tab", { name: "Нужен я" })).toHaveAttribute("aria-selected", "true");
    // As a swipe leaves it.
    await page.getByRole("tabpanel", { name: "Нужен я" }).evaluate((panel) => panel.parentElement!.scrollBy({ left: panel.clientWidth, behavior: "smooth" }));
    await expect(page.getByRole("tab", { name: "На проверке" })).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/column=review/);
    await linkOf(page, /^Уведомление после копирования/).click();
    await expect(page).toHaveURL(/\/chat\//);
    await page.goBack();
    await expect(page.getByRole("tab", { name: "На проверке" })).toHaveAttribute("aria-selected", "true");
  });
});
