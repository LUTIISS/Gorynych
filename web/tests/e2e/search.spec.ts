import type { Page } from "@playwright/test";
import { expect, isWide, ROUNDS, test } from "./setup.ts";
import { boxOf, commandKey, lanes, leftBelow, messageBox, messages, send, thread } from "./steps.ts";

const palette = (page: Page) => page.getByRole("dialog", { name: "Поиск" });
const field = (page: Page) => palette(page).getByRole("combobox");
const options = (page: Page) => palette(page).getByRole("option");
const inside = (page: Page) => palette(page).getByRole("group", { name: "В переписке" }).getByRole("option");
/** The one that Enter takes. */
const active = (page: Page) => palette(page).locator("[role=option][aria-selected=true]");

test("chats, projects and words are found without a mouse", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has its own way in");
  await page.goto(`${core.url}/chat/safari`);
  const command = await commandKey(page);
  await messageBox(page).fill("Не потеряйся");
  // The place of the key counts, not the letter: in the Russian layout it is "л".
  await page.evaluate((key) => {
    const held = { metaKey: key === "Meta", ctrlKey: key === "Control" };
    const press = new KeyboardEvent("keydown", { key: "л", code: "KeyK", ...held, bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(press);
  }, command);
  await expect(field(page)).toBeFocused();
  // Nothing is typed yet: the latest chats, without the archive and the trash.
  await expect(options(page)).toHaveText([
    /Порядок лимитов/,
    /Подложка вкладки/,
    /Загрузка видео/,
    /Уведомление после/,
    /Тексты для трёх/,
  ]);
  expect(core.sent("/api/search")).toHaveLength(0);

  await page.keyboard.type("видео");
  await expect(palette(page).getByRole("group", { name: "Чаты" }).getByRole("option")).toHaveText([/Загрузка видео/]);
  await expect(options(page).first().locator("mark")).toHaveText("видео");
  await expect(inside(page)).toHaveText([/Ты.*Загрузка видео больше 200 МБ/]);
  await expect(inside(page).locator("mark")).toHaveText("видео");
  expect(core.sent("/api/search").map(({ path }) => decodeURIComponent(path))).toEqual(["/api/search?q=видео"]);

  // Up from the first is the last, and the field tells those who listen where the choice stands.
  await page.keyboard.press("ArrowUp");
  await expect(active(page)).toContainText("больше 200 МБ");
  await expect(field(page)).toHaveAttribute("aria-activedescendant", (await active(page).getAttribute("id"))!);
  await page.keyboard.press("ArrowDown");
  await expect(active(page)).toHaveText(/^Загрузка видео/);

  await page.keyboard.press("Escape");
  await expect(palette(page)).toHaveCount(0);
  await expect(messageBox(page)).toBeFocused();
  await expect(messageBox(page)).toHaveValue("Не потеряйся");

  // From the archive by its name, with "е" for "ё" and in any order.
  await page.getByRole("button", { name: /^Найти/ }).click();
  await page.keyboard.type("оркестратора перенос");
  await expect(active(page)).toContainText("в архиве");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${core.url}/chat/old`);
  await expect(messageBox(page)).toBeFocused();
  // The words go into the address a moment after they were typed, and that must not open the search again.
  await page.waitForTimeout(500);
  await expect(palette(page)).toHaveCount(0);
  // The search is not a step in the history when it has led to a chat.
  await page.goBack();
  await expect(page).toHaveURL(`${core.url}/chat/safari`);

  await page.keyboard.press(`${command}+k`);
  await page.keyboard.type("studio");
  await expect(active(page)).toContainText("~/Projects/studio-site");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${core.url}/project/studio-site`);

  await page.keyboard.press(`${command}+k`);
  await page.keyboard.type("safari");
  await expect(active(page)).toContainText("Подложка вкладки");
  const opened = page.waitForEvent("popup");
  await page.keyboard.press(`${command}+Enter`);
  await expect(await opened).toHaveURL(`${core.url}/w/safari`);
  await expect(palette(page)).toHaveCount(0);
});

test("a found message opens its chat at that place, and a step back leads to the results", async ({
  page,
  core,
  isMobile,
  viewport,
}) => {
  await page.goto(`${core.url}/chats`);
  await page.getByRole("button", { name: /^Найти/ }).click();
  await expect(field(page)).toBeFocused();
  if (isMobile) {
    const { width, height } = await boxOf(palette(page));
    expect([Math.round(width), Math.round(height)]).toEqual([viewport!.width, viewport!.height]);
  }
  await field(page).fill("подложк");
  // Three of one chat at most, and it says that there are more.
  await expect(inside(page)).toHaveCount(3);
  await expect(palette(page).getByText("Есть ещё совпадения.")).toBeVisible();
  // Signs of Markdown do not get in the way of reading.
  await expect(inside(page).first()).toContainText("подложка #2a2725 на фоне");
  await inside(page).filter({ hasText: "motion.div" }).click();

  await expect(page).toHaveURL(/\/chat\/safari\?at=\d+$/);
  await expect(palette(page)).toHaveCount(0);
  const answer = lanes(page, "Claude").first();
  await expect(answer.getByText("Подложка тянется")).toBeInViewport();
  // The focus goes there too, and not back to where the search was opened from.
  await expect(page.locator("[data-anchor]:focus")).toContainText("Подложка тянется");
  const marked = await page.evaluate(() => [...(CSS.highlights.get("found") ?? [])].map(String));
  expect(new Set(marked)).toEqual(new Set(["Подложк", "подложк"]));

  // Another message of the same chat, which is open already.
  await page.keyboard.press(`${await commandKey(page)}+k`);
  await field(page).fill("теряется");
  await inside(page).filter({ hasText: "в тёмной теме подложка не теряется" }).click();
  await expect(page.locator("[data-anchor]:focus")).toContainText("Берём вариант Claude");
  await expect(page.getByText("Берём вариант Claude")).toBeInViewport();

  for (let step = 0; step < 3; step += 1) await page.goBack();
  await expect(field(page)).toHaveValue("подложк");
  await expect(inside(page)).toHaveCount(3);
  await field(page).press("Escape");
  await expect(page).toHaveURL(`${core.url}/chats`);
});

test("in an open chat every place with a word is found, one after the other, also where nothing is loaded yet", async ({ page, long, isMobile }) => {
  // Far above what the page begins with.
  const [old] = long.events.filter(({ body }) => body.kind === "answer");
  Object.assign(old!.body, { text: "Здесь была **ракета**." });
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  const bar = page.getByRole("search", { name: "Найти в этом чате" });
  const field = bar.getByRole("searchbox");
  if (isMobile) {
    await page.goto(`${long.url}/chat/long?open=search`);
    await page.getByRole("dialog", { name: "Поиск" }).getByRole("combobox").fill("найти в");
    await page.getByRole("option", { name: "Найти в этом чате" }).tap();
  } else await page.keyboard.press(`${await commandKey(page)}+f`);
  await expect(field).toBeFocused();

  await field.fill("Ответ 14");
  // 140 to 149, 114 and 14 itself. The newest one is in sight while one still types.
  await expect(bar.getByRole("status")).toHaveText("1 из 12");
  await expect(page.getByText("Ответ 149.")).toBeInViewport();
  await expect(field).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar.getByRole("status")).toHaveText("2 из 12");
  await expect(page.getByText("Ответ 148.")).toBeInViewport();
  await page.keyboard.press("Shift+Enter");
  await bar.getByRole("button", { name: "Ниже в чате" }).click();
  await expect(bar.getByRole("status")).toHaveText("12 из 12");
  await expect(page.getByText("Ответ 14.", { exact: true })).toBeInViewport();

  await field.fill("ракета");
  await expect(page.getByText("Здесь была ракета.")).toBeInViewport();
  await field.fill("нет такого слова");
  await expect(bar.getByRole("status")).toHaveText("Не нашлось");
  await field.press("Escape");
  await expect(bar).toHaveCount(0);
  // One stays where one was led to.
  await expect(page.getByText("Здесь была ракета.")).toBeInViewport();
  await expect(page).toHaveURL(`${long.url}/chat/long`);
});

test("an answer to earlier words never takes the place of a later one", async ({ page, core }) => {
  await page.goto(`${core.url}/chats?open=search`);
  const letGo = core.hold("q=под");
  const words = field(page);
  await words.fill("под");
  await expect.poll(() => core.sent("/api/search?q=под").length).toBe(1);
  await expect(palette(page).getByText("Ищу в переписке")).toBeVisible();
  const letGoOfLater = core.hold("q=кейс");
  await words.fill("кейс");
  await expect.poll(() => core.sent("/api/search?q=кейс").length).toBe(1);
  letGoOfLater();
  await expect(inside(page)).toHaveText([/по абзацу на каждый кейс/]);
  letGo();
  await page.waitForTimeout(300);
  await expect(inside(page)).toHaveText([/по абзацу на каждый кейс/]);
});

test("the search says when there is nothing, and when the Mac could not be asked", async ({ page, core }) => {
  await page.goto(`${core.url}/chats?open=search`);
  // One letter is in every message, so the Mac is not asked, and it must not sound as if there were nothing.
  await field(page).fill("ъ");
  await expect(palette(page).getByText("В переписке ищу от двух букв.")).toBeVisible();
  await expect(palette(page).getByText("Ничего не нашлось")).toHaveCount(0);
  await field(page).fill("ракета");
  await expect(palette(page).getByText("Ничего не нашлось").first()).toBeVisible();
  expect(core.sent("/api/search")).toHaveLength(1);
  await expect(options(page)).toHaveCount(0);

  core.failures.push({ request: "/api/search", how: "refuse", problem: "Поиск ещё не готов." });
  await field(page).fill("видео");
  // Titles are looked through right here, so they are found in any case.
  await expect(options(page)).toHaveText([/Загрузка видео/]);
  await expect(palette(page).getByRole("alert")).toHaveText("Переписку проверить не получилось. Поиск ещё не готов.");
  await palette(page).getByRole("button", { name: "Повторить" }).click();
  await expect(inside(page)).toHaveCount(1);
  await expect(palette(page).getByRole("alert")).toHaveCount(0);

  // The connection comes back, and what could not be asked is asked by itself.
  core.failures.push({ request: "/api/search", how: "drop", times: Number.POSITIVE_INFINITY });
  await field(page).fill("аккаунт");
  await expect(palette(page).getByRole("alert")).toContainText("Нет связи с Mac.");
  await core.stop();
  await expect(page.getByText("Нет связи с Mac, переподключаюсь")).toBeAttached();
  core.failures.length = 0;
  await core.wakeUp();
  await expect(inside(page)).toHaveCount(2, { timeout: 15_000 });
});

/** Where the middle of the found message is: 0 at the top of the view, 1 at its end. */
async function middleOf(page: Page, words: string) {
  const found = page.locator("[data-anchor]:focus");
  await expect(found).toContainText(words);
  const [view, piece] = [await boxOf(thread(page)), await boxOf(found)];
  return (piece.y + piece.height / 2 - view.y) / view.height;
}

test("a message far up is loaded in large steps and stands in the middle, and only what is around it is drawn", async ({
  page,
  long,
}) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  const letGo = long.hold("before=");
  await page.keyboard.press(`${await commandKey(page)}+k`);
  await field(page).fill("вопрос 20");
  // "Вопрос 120" has these words too, but the newest come first, and there is no "200".
  await inside(page).filter({ hasText: /Вопрос 20$/ }).click();
  await expect(page.getByRole("status", { name: "Ищу это место в чате" })).toBeVisible();
  letGo();

  const question = (round: number) => thread(page).getByText(`Вопрос ${round}`, { exact: true });
  await expect(question(20)).toBeInViewport({ ratio: 1 });
  const place = await middleOf(page, "Вопрос 20");
  expect(place).toBeGreaterThan(0.4);
  expect(place).toBeLessThan(0.6);
  // The page of the opening, and one large step for all the rest.
  expect(long.sent("/events").map(({ path }) => new URL(path, long.url).search)).toEqual([
    "?limit=100",
    expect.stringMatching(/^\?limit=500&before=\d+$/),
  ]);
  expect(await messages(page).count()).toBeLessThan(ROUNDS);
  await expect(page.getByRole("button", { name: "Вниз" })).toBeVisible();

  // The end of what is drawn is not the end of the chat, and nothing runs away from there by itself.
  const drawn = await messages(page).count();
  const lowest = await messages(page).last().locator("p").innerText();
  await thread(page).evaluate((view) => view.scrollTo(0, view.scrollHeight));
  await expect.poll(() => messages(page).count()).toBeGreaterThan(drawn);
  await page.waitForTimeout(200);
  await expect(thread(page).getByText(lowest, { exact: true })).toBeInViewport();

  // Reading on in both directions draws more, without a jump. It looks right after each step: the next one would lead past it.
  const readOn = (round: number, by: number) =>
    thread(page).evaluate(
      async (view, { words, by }) => {
        const isSeen = () => {
          const piece = [...view.querySelectorAll("*")].find((one) => one.childElementCount === 0 && one.textContent === words);
          const [place, sight] = [piece?.getBoundingClientRect(), view.getBoundingClientRect()];
          return place !== undefined && place.bottom > sight.top && place.top < sight.bottom;
        };
        if (isSeen()) return true;
        view.scrollBy(0, by);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return isSeen();
      },
      { words: `Вопрос ${round}`, by },
    );
  await expect.poll(() => readOn(1, -500), { intervals: [30], timeout: 15_000 }).toBe(true);
  await expect.poll(() => readOn(100, 700), { intervals: [30], timeout: 15_000 }).toBe(true);

  await page.getByRole("button", { name: "Вниз" }).click();
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
  // And from here on the chat is followed again.
  await send(page, "Дальше");
  const last = long.events.at(-1)!;
  expect(last.body).toMatchObject({ kind: "user", text: "Дальше" });
  await expect(messages(page).last()).toBeInViewport();
});

test("what is written while a found message is read does not pull the page away", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long?at=58`);
  await expect(page.getByText("Вопрос 20", { exact: true })).toBeInViewport();
  const before = await middleOf(page, "Вопрос 20");
  const claude = long.actor("long", 0);
  for (let line = 0; line < 12; line += 1) claude.say(`Новая строка ${line}\n\nи ещё одна`);
  long.actor("long", 1).ask({ tool: "Команда", title: "pnpm dev", detail: "pnpm dev" });
  // The ask is not drawn, and is told about all the same. Pressing leads to it.
  const waits = page.getByRole("button", { name: "Codex ждёт ответа" });
  await expect(waits).toBeVisible();
  expect(await middleOf(page, "Вопрос 20")).toBeCloseTo(before, 2);
  await expect(page.getByText("Новая строка 11")).toHaveCount(0);
  await waits.click();
  await expect(page.getByRole("button", { name: "Разрешить" })).toBeInViewport({ ratio: 1 });
  await expect(waits).toHaveCount(0);
});

test("a message that is not there is told about, and the chat opens at its end", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long?at=99999`);
  await expect(page.getByText("Этого сообщения в чате нет, показываю конец.")).toBeVisible();
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);
});

test("a place that could not be loaded can be asked for again", async ({ page, long }) => {
  long.failures.push({ request: "GET /api/chats/long/events", how: "refuse", problem: "Не сейчас", times: 0 });
  await page.route("**/events?*before=*", (route) => route.abort(), { times: 3 });
  await page.goto(`${long.url}/chat/long?at=58`);
  await expect(page.getByText("Чат не загрузился")).toBeVisible();
  await page.unrouteAll();
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(page.getByText("Вопрос 20", { exact: true })).toBeInViewport();
});
