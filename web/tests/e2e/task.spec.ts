import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { inTeam } from "../mock/from-above.ts";
import { word } from "../mock/language.ts";
import { hindrances, pastTheEdge, tooSmall } from "./checks.ts";
import { png } from "./pictures.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, isApart } from "./steps.ts";

// A task of GitHub that is read right here.

const ON_GITHUB = "https://github.com/example/gorynych";
const TAB = "Подложка вкладки растягивается в Safari";
const HOLDS = "Подложку держит сама вкладка";
const TURN = "Страница дёргается при повороте iPad";
const wide = (page: Page) => isWide(page.viewportSize()?.width);
/** Beside the columns, or over the whole page. */
const task = (page: Page) =>
  wide(page) ? page.getByRole("complementary", { name: word("Задача", "Task"), exact: true }) : page.getByRole("dialog", { name: word(/^(Задача|Пул-реквест) #\d+$/, /^(Issue|Pull request|Task) #\d+$/) });
const linkOf = (page: Page, title: string) =>
  page.locator("[data-card]").filter({ has: page.locator("p:first-child", { hasText: title }) }).locator("[data-go]");
/** At its title: in the middle of a card may lie the chat that is about it, and that leads somewhere else. */
const press = (page: Page, title: string) => linkOf(page, title).click({ position: { x: 40, y: 18 } });
const moves = (core: MockCore) => core.sent("PATCH /api/boards/PVT_release/cards/").map(({ body }) => (body as { column: string }).column);

/** The board of the team, at the column where the three are that one works on. */
async function open(page: Page, core: MockCore, settings: Record<string, unknown> = {}) {
  inTeam(core);
  core.state.settings = { ...core.state.settings, boardView: "team", ...settings };
  await page.goto(`${core.url}/board?column=d4`);
  await expect(linkOf(page, TAB)).toBeVisible();
}

test("a press on a card opens the task here, and a step back leads to the board as it was", async ({ page, core }) => {
  await open(page, core);
  await press(page, TAB);
  await expect(task(page).getByRole("heading", { name: TAB })).toBeVisible();
  await expect(task(page)).toContainText("Когда переключаешь вкладки лимитов");
  await expect(task(page)).toContainText("example/gorynych");
  // Whoever wants the page of GitHub has it, and every browser can open the card there in a tab of its own.
  await expect(task(page).getByRole("link", { name: "Открыть на GitHub" })).toHaveAttribute("href", `${ON_GITHUB}/issues/18`);
  await expect(linkOf(page, TAB)).toHaveAttribute("href", `${ON_GITHUB}/issues/18`);
  await page.reload();
  await expect(task(page)).toContainText("Когда переключаешь вкладки лимитов");
  await page.goBack();
  await expect(task(page)).toHaveCount(0);
  await expect(linkOf(page, TAB)).toBeVisible();
  await expect(page).toHaveURL(/\/board\?column=d4$/);
});

test("what was written and said there is read here as people meant it", async ({ page, core }) => {
  await open(page, core);
  core.above.pictures["https://github.com/user-attachments/assets/stretched"] = png(120, 40);
  await press(page, TAB);
  const text = task(page).getByRole("region", { name: "Текст задачи" });
  await expect(text.getByRole("listitem").filter({ hasText: "Открыть Горыныча в Safari 26" })).toBeVisible();
  await expect(text, "a hint of the template is for whoever writes").not.toContainText("Расскажи, что случилось");
  const picture = text.getByRole("img", { name: "Подложка на всю строку" });
  await picture.scrollIntoViewIfNeeded();
  await expect.poll(() => picture.evaluate((one) => (one as HTMLImageElement).naturalWidth)).toBe(120);
  const talk = text.getByRole("region", { name: "Обсуждение" });
  await expect(talk.locator("li").filter({ hasText: "На iPhone то же самое" })).toContainText("masha");
  // A program writes long reports, so that is one line until somebody wants it.
  await expect(talk.getByRole("table")).toHaveCount(0);
  await talk.getByRole("button", { name: "Показать" }).click();
  await expect(talk.getByRole("table")).toContainText("Ready");
  // A number leads to that task, right here.
  await text.getByRole("link", { name: "#22" }).click();
  await expect(task(page).getByRole("heading", { name: "Подсказки клавиш плохо видно в светлой теме" })).toBeVisible();
  await expect(task(page)).toContainText("Описания нет.");
  await page.goBack();
  await expect(task(page), "one step leads out of all of them").toHaveCount(0);
});

test("a pull request says what it changes, what was decided about it, and what it closes", async ({ page, core }) => {
  await open(page, core);
  await press(page, HOLDS);
  await expect(task(page)).toContainText("Можно вливать");
  await expect(task(page)).toContainText(/3 файла\s*\+82\s*−64\s*limits-tabs\s*2 замечания в коде/);
  const talk = task(page).getByRole("region", { name: "Обсуждение" });
  await expect(talk.locator("li").first()).toContainText(/petya\s*Просит правки/);
  await expect(talk.locator("li").last()).toContainText(/masha\s*Одобрено/);
  await expect(task(page).getByRole("list", { name: "Что с ней связано" }).getByRole("link")).toContainText(TAB);
  // Whoever has written it says so in the text as well. The one above the text is as large as a finger.
  await task(page).getByRole("link", { name: "#18" }).first().click();
  await expect(task(page).getByRole("heading", { name: TAB })).toBeVisible();
});

test("its status is changed where it is read, and the board shows it at once", async ({ page, core }) => {
  await open(page, core, { movesCards: true });
  await press(page, TAB);
  const status = task(page).getByRole("button", { name: "Статус: In review, доска «Выпуск 0.3»" });
  await status.click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Backlog", "Ready", "In progress", "In review", "Done"]);
  await expect(page.getByRole("menuitemradio", { name: "In review" })).toBeChecked();
  await page.getByRole("menuitemradio", { name: "Done" }).click();
  await expect(task(page).getByRole("button", { name: "Статус: Done, доска «Выпуск 0.3»" })).toBeVisible();
  await expect.poll(() => moves(core)).toEqual(["e5"]);
  await expect(page.locator("[data-column=e5]").locator("[data-card] > p:first-child").filter({ hasText: TAB })).toHaveCount(1);
});

test("whoever has moved a card can begin the chat at once: the word about it does not lie on that button", async ({ page, core }) => {
  await open(page, core, { movesCards: true });
  const said = page.locator("[data-notices] > *");
  const begin = page.getByRole("button", { name: "Начать ещё один чат" });
  // On a tablet, and over the page of a project, the task lies at the right, and the notice in the middle reaches into it.
  const [board, project] = ["board?column=d4&", "project/gorynych?"];
  const places: [width: number, over: string, to: string][] = wide(page)
    ? [[834, board, "Done"], [1024, board, "Ready"], [1280, board, "Backlog"], [1280, project, "Done"]]
    : [[320, board, "Done"], [393, board, "Ready"]];
  for (const [width, over, to] of places) {
    await page.setViewportSize({ width, height: 852 });
    await page.goto(`${core.url}/${over}open=task&for=${encodeURIComponent("github.com/example/gorynych/issues/18")}`);
    await page.getByRole("button", { name: /^Статус:/ }).click();
    await page.getByRole("menuitemradio", { name: to }).click();
    await expect(said).toContainText(`теперь в колонке «${to}»`);
    await expect.poll(() => isApart(said, begin), `${width}, ${over}`).toBe(true);
  }
});

test("a chat begins from what one has read", async ({ page, core }) => {
  await open(page, core);
  await page.goto(`${core.url}/board?column=c3`);
  await press(page, TURN);
  await task(page).getByRole("button", { name: "Начать чат" }).click();
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue(
    `Возьми задачу #24: ${TURN}\n${ON_GITHUB}/issues/24`,
  );
  await page.goBack();
  await expect(task(page).getByRole("heading", { name: TURN }), "and the way back leads to the task").toBeVisible();
});

test("a task is taken where it is read, or from the menu of its card, and given back", async ({ page, core }) => {
  const TEXTS = "Собрать тексты для первой страницы";
  await open(page, core, { tasksOf: "all" });
  await page.goto(`${core.url}/board?column=a1`);
  await press(page, TEXTS);
  // Somebody has it already, so the person comes along.
  await expect(task(page)).toContainText("masha");
  await task(page).getByRole("button", { name: "Добавить себя" }).click();
  await expect(task(page)).toContainText("ты, masha");
  await expect.poll(() => core.sent("PUT /api/tasks/mine").map(({ body }) => body)).toEqual([{ url: `${ON_GITHUB}/issues/12`, mine: true }]);
  await page.getByRole("status").filter({ hasText: "Задача #12 теперь на тебе" }).getByRole("button", { name: "Вернуть" }).click();
  await expect(task(page)).not.toContainText("ты, masha");
  await expect(task(page).getByRole("button", { name: "Добавить себя" })).toBeVisible();

  // Nobody has it.
  core.above.boards.PVT_release!.cards.find((one) => one.task?.number === 12)!.task!.assignees = [];
  await page.goto(`${core.url}/board?column=a1`);
  const texts = page.locator("[data-card]").filter({ hasText: TEXTS });
  await texts.getByRole("button", { name: /^Действия:/ }).click();
  await page.getByRole("menuitem", { name: "Взять себе" }).click();
  await expect(texts).toContainText("ты");
  await expect.poll(() => core.sent("PUT /api/tasks/mine").length).toBe(3);

  // A pull request belongs to whoever has opened it.
  await page.goto(`${core.url}/board?column=c3`);
  await press(page, "Доска вместо старого оркестратора");
  await expect(task(page)).toContainText("Черновик");
  await expect(task(page).getByRole("button", { name: /^(Взять|Добавить) себ/ })).toHaveCount(0);
});

test("its card goes along when the work begins, if the person wants that", async ({ page, core }) => {
  const HINTS = "Подсказки клавиш плохо видно в светлой теме";
  const follow = page.getByRole("checkbox", { name: "Заодно перенести #22 в «In progress» на GitHub" });
  const begin = async (title: string, column: string) => {
    await page.goto(`${core.url}/board?column=${column}`);
    await press(page, title);
    await task(page).getByRole("button", { name: /^Начать/ }).click();
    await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue(new RegExp(title));
  };
  const start = () => page.getByRole("button", { name: "Начать чат" }).click();
  await open(page, core);
  await begin(HINTS, "b2");
  await expect(follow, "nothing leaves the Mac by itself").not.toBeChecked();
  await start();
  await expect(page).toHaveURL(/\/chat\//);
  expect(moves(core)).toEqual([]);

  await begin(HINTS, "b2");
  await follow.check();
  await start();
  await expect(page).toHaveURL(/\/chat\//);
  await expect.poll(() => moves(core)).toEqual(["c3"]);
  const said = page.getByRole("status").filter({ hasText: `${HINTS}: теперь в колонке «In progress»` });
  await said.getByRole("button", { name: "Вернуть" }).click();
  await expect.poll(() => moves(core)).toEqual(["c3", "b2"]);
  // It is remembered, and there is nothing to say where nothing would move.
  await begin(HINTS, "b2");
  await expect(follow).toBeChecked();
  await page.getByRole("textbox", { name: "С чего начать" }).fill("");
  await expect(follow).toHaveCount(0);
  await begin(TURN, "c3");
  await expect(page.getByRole("checkbox", { name: /^Заодно перенести/ })).toHaveCount(0);
});

test("a task that does not come says why, and its title is there all the same", async ({ page, core }) => {
  await open(page, core);
  core.failures.push({ request: "GET /api/tasks/text", how: "refuse", problem: "GitHub не успел ответить" });
  await press(page, TAB);
  await expect(task(page).getByRole("heading", { name: TAB })).toBeVisible();
  const failure = task(page).getByRole("alert");
  await expect(failure).toContainText("Задача не открылась");
  await expect(failure).toContainText("GitHub не успел ответить");
  await failure.getByRole("button", { name: "Повторить" }).click();
  await expect(task(page)).toContainText("Когда переключаешь вкладки лимитов");
  // What was read stays when the next question fails.
  core.failures.push({ request: "GET /api/tasks/text", how: "refuse", problem: "Нет связи с GitHub" });
  await task(page).getByRole("button", { name: "Спросить GitHub ещё раз" }).click();
  await expect(task(page)).toContainText("Нет связи с GitHub. Здесь то, что было только что.");
  await expect(task(page)).toContainText("Когда переключаешь вкладки лимитов");
});

test("a picture that does not come stays a link, and none is loaded from anywhere but GitHub", async ({ page, core }) => {
  await open(page, core);
  const text = core.above.texts[`${ON_GITHUB}/issues/18`]!;
  text.body = `${text.body}\n\n![Чужая](https://example.com/spy.png)`;
  await press(page, TAB);
  const body = task(page).getByRole("region", { name: "Текст задачи" });
  await body.getByText("Похоже на").scrollIntoViewIfNeeded();
  await expect(body.getByRole("link", { name: /Подложка на всю строку/ })).toHaveAttribute("href", "https://github.com/user-attachments/assets/stretched");
  await expect(body.getByRole("link", { name: /Чужая/ })).toHaveAttribute("href", "https://example.com/spy.png");
  await expect(body.getByRole("img", { name: /Подложка|Чужая/ })).toHaveCount(0);
});

test("whoever may only read boards gets the right to move cards with a code", async ({ page, core }) => {
  await open(page, core, { movesCards: true });
  core.failures.push({ request: "PATCH /api/boards", how: "refuse", code: "may_not_move", problem: "У программы gh нет права менять доски" });
  await press(page, TAB);
  await task(page).getByRole("button", { name: /^Статус: In review/ }).click();
  await page.getByRole("menuitemradio", { name: "Done" }).click();
  await expect(task(page).getByRole("button", { name: /^Статус: In review/ }), "it is back where it was").toBeVisible();
  // It stands over the task, also where that takes the whole screen.
  await page.getByRole("status").filter({ hasText: "нет права менять доски" }).getByRole("button", { name: "Разрешить" }).click();
  await expect(page.getByRole("dialog", { name: "Вход в GitHub" })).toContainText("получит право менять доски");
  await expect.poll(() => core.sent("POST /api/tasks/login?moves=true").length).toBe(1);
});

test("a task of a project is read over its page as well", async ({ page, core }) => {
  inTeam(core);
  await page.goto(`${core.url}/project/gorynych`);
  // The chat that is about it has the same words, and stands under them.
  const row = page.getByRole("list", { name: "Открытые задачи" }).getByRole("listitem").filter({ hasText: "#18" });
  await row.getByRole("link", { name: TAB }).first().click();
  const dialog = page.getByRole("dialog", { name: "Задача #18" });
  await expect(dialog).toContainText("Когда переключаешь вкладки лимитов");
  await dialog.getByRole("button", { name: wide(page) ? "Закрыть" : "Назад" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(`${core.url}/project/gorynych`);
});

test.describe("on a wide screen", () => {
  test.skip(({ isMobile }) => isMobile, "a phone shows one thing at a time");

  test("the task stands beside the columns, and a press on another card shows that one", async ({ page, core }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, core);
    const [field, before] = [page.getByRole("main").getByRole("searchbox"), await boxOf(page.getByRole("main").getByRole("searchbox"))];
    await press(page, "Вход по лицу на телефоне");
    const panel = await boxOf(task(page));
    expect(await boxOf(field), "the head stays as it is").toEqual(before);
    expect(panel.x + panel.width).toBe(1440);
    // Its card would be under the task, so the columns have moved.
    const card = await boxOf(page.locator("[data-card]").filter({ hasText: "Вход по лицу на телефоне" }));
    expect(card.x + card.width).toBeLessThanOrEqual(panel.x);
    await expect(linkOf(page, "Вход по лицу на телефоне")).toHaveAttribute("aria-current", "true");

    await press(page, TAB);
    await expect(task(page).getByRole("heading", { name: TAB })).toBeVisible();
    await expect(page.locator("[aria-current=true][data-go]")).toHaveCount(1);
    await task(page).getByRole("button", { name: "Закрыть" }).click();
    await expect(task(page)).toHaveCount(0);
  });

  test("in the app it begins right under the head of the board, which has left the strip of macOS free already", async ({ page, core }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    core.app = { atLogin: false, notices: true };
    await open(page, core);
    await press(page, TAB);
    const [panel, number] = [await boxOf(task(page)), await boxOf(task(page).getByRole("heading", { level: 2 }).first())];
    expect(number.y - panel.y).toBeLessThan(20);
  });

  test("in a window of its own it is read as well, and nothing leads from there to other places", async ({ page, core }) => {
    inTeam(core);
    await page.goto(`${core.url}/o/gorynych?open=task&for=${encodeURIComponent("github.com/example/gorynych/issues/18")}`);
    const dialog = page.getByRole("dialog", { name: "Задача #18" });
    await expect(dialog).toContainText("Когда переключаешь вкладки лимитов");
    await expect(dialog.getByRole("button", { name: /^Начать/ })).toHaveCount(0);
  });

  test("with the keyboard one opens it, reads on, and is back at the card", async ({ page, core }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, core);
    await linkOf(page, TAB).focus();
    await page.keyboard.press("Enter");
    await expect(task(page).getByRole("region", { name: "Текст задачи" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(task(page)).toHaveCount(0);
    await expect(linkOf(page, TAB)).toBeFocused();
    // A menu that is open takes the key first.
    await page.keyboard.press("Enter");
    await task(page).getByRole("button", { name: /^Статус:/ }).press("Enter");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitemradio")).toHaveCount(0);
    await expect(task(page)).toBeVisible();
  });
});

test("in every width and in both themes it can be read and pressed", async ({ page, core }) => {
  for (const theme of ["light", "dark"]) {
    await open(page, core, { theme });
    core.above.pictures["https://github.com/user-attachments/assets/stretched"] = png(1200, 400);
    for (const width of wide(page) ? [834, 1280, 1440] : [320, 393]) {
      await page.setViewportSize({ width, height: 852 });
      await page.goto(`${core.url}/board?column=d4&open=task&for=${encodeURIComponent("github.com/example/gorynych/issues/18")}`);
      await expect(page.getByText("Когда переключаешь вкладки лимитов")).toBeVisible();
      // It comes in from the side.
      await expect.poll(async () => Object.values(await pastTheEdge(page)).flat(), `${width}`).toEqual([]);
      if (width < 768) expect(await tooSmall(page), `${width}`).toEqual([]);
    }
    if (!wide(page)) {
      await page.goto(`${core.url}/board?column=d4&open=task&for=${encodeURIComponent("github.com/example/gorynych/pull/31")}`);
      await expect(page.getByText("2 замечания в коде")).toBeVisible();
      expect(await tooSmall(page), "a pull request").toEqual([]);
    }
    expect(await hindrances(page, wide(page) ? "main" : "[role=dialog]"), theme).toEqual([]);
  }
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("everything around the words of the team is English", async ({ page, core }) => {
    inTeam(core);
    core.state.settings = { boardView: "team" };
    await page.goto(`${core.url}/board?column=d4`);
    await press(page, "The tab itself carries the highlight");
    await expect(task(page)).toContainText(/3 files\s*\+82\s*−64\s*limits-tabs\s*2 remarks in the code/);
    await expect(task(page).getByRole("region", { name: "Discussion" })).toContainText(/petya\s*Asks for changes/);
    await expect(task(page).getByRole("button", { name: "Start another chat" })).toBeVisible();
  });
});
