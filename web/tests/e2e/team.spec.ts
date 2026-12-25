import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromAbove, inTeam } from "../mock/from-above.ts";
import { word } from "../mock/language.ts";
import { hindrances, pastTheEdge, tooSmall } from "./checks.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, chip, filter, openFilters } from "./steps.ts";

// The board of a team as it is on GitHub: the other way to look at the board.

const RELEASE = "PVT_release";
const group = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const view = (page: Page, name: string) => page.getByRole("radiogroup", { name: word("Что на доске", "What the board shows") }).getByRole("radio", { name });
const boards = (page: Page) => page.getByRole("group", { name: word("Доски", "Boards"), exact: true }).getByRole("button");
/** By its title: the chat that stands on another card may have the same words. */
const card = (page: Page, title: string) => page.locator("[data-card]").filter({ has: page.locator("p:first-child", { hasText: title }) });
const linkOf = (page: Page, title: string) => card(page, title).locator("[data-go]");
const wide = (page: Page) => isWide(page.viewportSize()?.width);

/** A column with its cards. A phone shows one at a time, and it is gone to by its name. */
async function column(page: Page, name: string) {
  if (wide(page)) return page.getByRole("region", { name: new RegExp(`^${name}, \\d+$`) });
  await page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
  const panel = page.getByRole("tabpanel", { name: new RegExp(`^${name}`) });
  await expect.poll(async () => Math.round((await boxOf(panel)).x)).toBe(0);
  return panel;
}
const titles = async (page: Page, name: string) => (await column(page, name)).locator("[data-card] > p:first-child");

async function open(page: Page, core: MockCore) {
  inTeam(core);
  core.state.settings = { ...core.state.settings, boardView: "team" };
  await page.goto(`${core.url}/board`);
  await expect(page.getByRole(wide(page) ? "region" : "tab", { name: /^In review/ })).toBeVisible();
}

const TURN = "Страница дёргается при повороте iPad";
const TAB = "Подложка вкладки растягивается в Safari";
const HOLDS = "Подложку держит сама вкладка";
const FOLD = "Сводка умеет сворачиваться";
const HINTS = "Подсказки клавиш плохо видно в светлой теме";

test("the board of the team has its own columns, its names and its order, and it is remembered", async ({ page, core }) => {
  inTeam(core);
  await page.goto(`${core.url}/board`);
  await view(page, "GitHub").check();
  await expect(await titles(page, "In review")).toHaveText([TAB, HOLDS, FOLD]);
  await expect(await titles(page, "In progress")).toHaveText([TURN]);
  await expect(await titles(page, "Ready")).toHaveText([HINTS]);
  await expect(await titles(page, "Done")).toHaveText(["Вход по лицу на телефоне"]);
  // An empty one is there as well, as on GitHub.
  await expect(await titles(page, "Backlog")).toHaveCount(0);
  const names = page.getByRole(wide(page) ? "region" : "tab").filter({ hasText: /\d$/ });
  if (!wide(page)) await expect(names).toHaveText([/^Backlog/, /^Ready/, /^In progress/, /^In review/, /^Done/]);
  await expect.poll(() => core.state.settings.boardView).toBe("team");
  await page.reload();
  await expect(await titles(page, "In review")).toHaveCount(3);
  await view(page, "Чаты").check();
  await expect(page.getByRole(wide(page) ? "region" : "tab", { name: /^Нужен я/ })).toBeVisible();
});

test("the boards stand beside each other with how much on each is the person's, and what stands on none", async ({ page, core }) => {
  inTeam(core);
  core.above.mine!.tasks.push({ ...core.above.mine!.tasks.at(-1)!, number: 6, title: "Подвал сайта", url: "https://github.com/studio/landing/issues/6", stands: [] });
  core.above.boards.none = {
    ...core.above.boards[RELEASE]!,
    id: "none",
    title: "Без доски",
    url: undefined,
    columns: [{ id: "open", name: "Открыты", color: "green" }, { id: "merged", name: "Влиты", color: "purple" }],
    cards: [{ id: "6", column: "open", task: core.above.mine!.tasks.at(-1)! }],
  };
  core.state.settings = { boardView: "team" };
  await page.goto(`${core.url}/board`);
  // The issue and its own pull request are one work, so there are four and not five.
  await expect(boards(page)).toHaveText([/^Выпуск 0\.3\s*4/, /^Сайт студии\s*1/, /^Без доски\s*1/]);
  await expect(boards(page).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: "Открыть доску на GitHub" })).toHaveAttribute("href", "https://github.com/orgs/example/projects/3");
  await boards(page).nth(1).click();
  await expect(await titles(page, "В работе")).toHaveText(["Заголовок на первом экране"]);
  await expect.poll(() => core.state.settings.teamBoard).toBe("PVT_studio");
  await boards(page).nth(2).click();
  await expect(await titles(page, "Открыты")).toHaveText(["Подвал сайта"]);
  // Where no board says it, a card cannot be put anywhere.
  await card(page, "Подвал сайта").getByRole("button", { name: /^Действия:/ }).click();
  await expect(page.getByRole("menuitem", { name: "Начать чат" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Перенести/ })).toHaveCount(0);
});

test("a board is looked at in every way that the team has for it, and each board remembers its own", async ({ page, core }) => {
  inTeam(core);
  core.above.boards[RELEASE]!.views.push({ id: "PVTV_look", name: "Дизайн" });
  core.above.labels.PVTV_look = "вид";
  core.state.settings = { boardView: "team", movesCards: true };
  await page.goto(`${core.url}/board`);
  const seenAs = (name: string) => page.getByRole("button", { name: `Вид доски: ${name}` });
  await seenAs("Всё").click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Всё", "Дизайн"]);
  await page.getByRole("menuitemradio", { name: "Дизайн" }).click();
  await expect(await titles(page, "Ready")).toHaveText([HINTS]);
  await expect(await titles(page, "In review")).toHaveCount(0);
  await expect.poll(() => core.state.settings.teamViews).toEqual({ [RELEASE]: "PVTV_look" });
  // A card goes into a column of the view that is looked at.
  await column(page, "Ready");
  await card(page, HINTS).getByRole("button", { name: /^Действия:/ }).click();
  await page.getByRole("menuitem", { name: "Перенести в «Done»" }).click();
  await expect.poll(() => core.sent("PATCH /api/boards/").map(({ body }) => body)).toEqual([{ column: "e5", view: "PVTV_look" }]);
  await page.reload();
  await expect(seenAs("Дизайн")).toBeVisible();
  await expect(await titles(page, "Done")).toHaveText([HINTS]);
  // Where there is only one way there is nothing to choose.
  await boards(page).nth(1).click();
  await expect(await titles(page, "В работе")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Вид доски/ })).toHaveCount(0);
});

test("a way to look at a board that the team takes away is gone here too, and its name stands over no other cards", async ({ page, core }) => {
  inTeam(core);
  const { views } = core.above.boards[RELEASE]!;
  views.push({ id: "PVTV_look", name: "Дизайн" });
  core.above.labels.PVTV_look = "вид";
  core.state.settings = { boardView: "team" };
  await page.clock.install();
  await page.goto(`${core.url}/board`);
  await page.getByRole("button", { name: "Вид доски: Всё" }).click();
  await page.getByRole("menuitemradio", { name: "Дизайн" }).click();
  await expect(await titles(page, "Ready")).toHaveText([HINTS]);
  await expect(await titles(page, "In review")).toHaveCount(0);
  // Somebody deletes it on GitHub while it is looked at here. Once a minute the page asks again.
  views.pop();
  await page.clock.fastForward(61_000);
  await expect(page.getByRole("button", { name: /^Вид доски/ })).toHaveCount(0);
  await expect(await titles(page, "In review")).toHaveCount(3);
});

test("a chat stands on the card of its task, and another one begins with a press", async ({ page, core }) => {
  await open(page, core);
  await column(page, "In progress");
  await card(page, TURN).getByRole("button", { name: /^Начать чат/ }).click();
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue(/^Возьми задачу #24: Страница дёргается/);
  await page.goBack();
  await column(page, "In review");
  await expect(card(page, TAB).getByRole("button", { name: /^Начать чат/ })).toHaveCount(0);
  await card(page, TAB).getByRole("list", { name: "Что с ней связано" }).getByRole("link").click();
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
});

test("a card is moved on GitHub after the person has said yes once, and it can be taken back", async ({ page, core }) => {
  await open(page, core);
  const take = async (to: string) => {
    await card(page, HINTS).getByRole("button", { name: /^Действия:/ }).click();
    await page.getByRole("menuitem", { name: `Перенести в «${to}»` }).click();
  };
  const moves = () => core.sent(`PATCH /api/boards/${RELEASE}/cards/`).map(({ body }) => (body as { column: string }).column);
  await column(page, "Ready");
  await take("In progress");
  const dialog = page.getByRole("alertdialog", { name: "Перенести карточку на GitHub?" });
  await expect(dialog).toContainText(`«${HINTS}» встанет в колонку «In progress» на доске «Выпуск 0.3». Это увидит вся команда.`);
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await expect(dialog).toHaveCount(0);
  expect(moves(), "nothing has left the Mac").toEqual([]);

  await take("In progress");
  await dialog.getByRole("button", { name: "Перенести" }).click();
  await expect(await titles(page, "In progress")).toHaveText([TURN, HINTS]);
  await expect.poll(moves).toEqual(["c3"]);
  await page.getByRole("status").filter({ hasText: "теперь в колонке «In progress»" }).getByRole("button", { name: "Вернуть" }).click();
  await expect(await titles(page, "Ready")).toHaveText([HINTS]);
  await expect.poll(moves).toEqual(["c3", "b2"]);
  // From now on without a question.
  await take("Done");
  await expect(await titles(page, "Done")).toHaveCount(2);
  await expect.poll(moves).toEqual(["c3", "b2", "e5"]);
});

test("the place for cards without a status goes away with the last of them, and nothing else does", async ({ page, core }) => {
  inTeam(core);
  core.above.boards[RELEASE]!.cards.find(({ task }) => task?.number === 22)!.column = undefined;
  core.state.settings = { boardView: "team", movesCards: true };
  await page.goto(`${core.url}/board`);
  await expect(await titles(page, "Без статуса")).toHaveText([HINTS]);
  await card(page, HINTS).getByRole("button", { name: /^Действия:/ }).click();
  await page.getByRole("menuitem", { name: "Перенести в «Ready»" }).click();
  await expect(page.getByRole(wide(page) ? "region" : "tab", { name: /^Без статуса/ })).toHaveCount(0);
  // On a phone that was the column in sight.
  await expect(await titles(page, "Ready")).toHaveText([HINTS]);
  await card(page, HINTS).getByRole("button", { name: /^Действия:/ }).click();
  await expect(page.getByRole("menuitem", { name: "Перенести в «Done»" })).toBeVisible();
});

test("a card stays where it was put, also when an answer from before comes after it", async ({ page, core }) => {
  core.state.settings = { movesCards: true };
  await page.clock.install();
  // The first answer has to be there before the next one is held back.
  await open(page, core);
  await column(page, "Ready");
  /** GitHub takes its time with a request, until the returned function is called. What it says is from the moment when it was asked. */
  const hold = async (what: RegExp, isAsked: boolean) => {
    let go = () => {};
    const gone = new Promise<void>((resolve) => (go = resolve));
    await page.route(what, async (route) => {
      const response = isAsked ? await route.fetch() : undefined;
      await gone;
      await (response ? route.fulfill({ response }) : route.continue());
    }, { times: 1 });
    return go;
  };
  /** Once a minute the page asks again. The new title says that the answer is there. */
  const askAgain = async (title: string) => {
    core.above.boards[RELEASE]!.cards.find(({ task }) => task?.number === 24)!.task!.title = title;
    const asked = page.waitForRequest(new RegExp(`/api/boards/${RELEASE}\\b(?!/)`));
    await page.clock.fastForward(61_000);
    await asked;
  };
  const put = async (to: string) => {
    await card(page, HINTS).getByRole("button", { name: /^Действия:/ }).click();
    await page.getByRole("menuitem", { name: `Перенести в «${to}»` }).click();
  };
  const moves = () => core.sent(`PATCH /api/boards/${RELEASE}/cards/`).map(({ body }) => (body as { column: string }).column);

  // Asked before the card was moved, and answered afterwards.
  const answer = await hold(new RegExp(`/api/boards/${RELEASE}\\b(?!/)`), true);
  await askAgain("Страница дёргается, раз");
  await put("Done");
  await expect.poll(moves).toEqual(["e5"]);
  answer();
  await expect(card(page, "Страница дёргается, раз")).toHaveCount(1);
  await expect(await titles(page, "Done")).toHaveCount(2);

  // Asked and answered while the card was on its way.
  const arrive = await hold(new RegExp(`/api/boards/${RELEASE}/cards/`), false);
  await put("Backlog");
  await askAgain("Страница дёргается, два");
  await expect(card(page, "Страница дёргается, два")).toHaveCount(1);
  arrive();
  await expect.poll(moves).toEqual(["e5", "a1"]);
  await expect(await titles(page, "Backlog")).toHaveText([HINTS]);
});

test("a card that GitHub does not move is back where it was, with the reason", async ({ page, core }) => {
  await open(page, core);
  core.state.settings = { boardView: "team", movesCards: true };
  await page.reload();
  const problem = "У программы gh нет права менять доски. Набери в Терминале: gh auth refresh --scopes project";
  core.failures.push({ request: `PATCH /api/boards/${RELEASE}/cards`, how: "refuse", problem });
  await column(page, "Ready");
  await card(page, HINTS).getByRole("button", { name: /^Действия:/ }).click();
  await page.getByRole("menuitem", { name: "Перенести в «Done»" }).click();
  await expect(page.getByRole("alert").filter({ hasText: problem })).toBeVisible();
  await expect(await titles(page, "Ready")).toHaveText([HINTS]);
});

test.describe("on a wide screen", () => {
  test.skip(({ isMobile }) => isMobile, "a finger moves cards from their menu");

  test("a card is carried with the hand and with the keys into any column of the team", async ({ page, core }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    await open(page, core);
    core.state.settings = { boardView: "team", movesCards: true };
    await page.reload();
    const [from, to] = [await boxOf(card(page, HINTS)), await boxOf(await column(page, "In review"))];
    await page.mouse.move(from.x + 60, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + 90, from.y + 40, { steps: 3 });
    await page.mouse.move(to.x + to.width / 2, to.y + 200, { steps: 6 });
    await expect(await column(page, "Backlog")).toHaveCSS("outline-style", "dashed");
    await page.mouse.up();
    // Where it stands on the board of the team, and not at the end.
    await expect(await titles(page, "In review")).toHaveText([TAB, HOLDS, FOLD, HINTS]);

    await linkOf(page, TURN).focus();
    await page.keyboard.press(" ");
    const said = group(page, "Выпуск 0.3").getByRole("status");
    await page.keyboard.press("ArrowLeft");
    await expect(said).toHaveText("Колонка: Ready");
    await page.keyboard.press("Enter");
    await expect(await titles(page, "Ready")).toHaveText([TURN]);
    await expect(linkOf(page, TURN)).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(linkOf(page, TAB)).toBeFocused();
  });
});

test("everybody's cards say whose they are, with the notes that the team has put there", async ({ page, core }) => {
  await open(page, core);
  await filter(page, "Все");
  await expect(await titles(page, "Backlog")).toHaveText(["Спросить студию про шрифт", "Собрать тексты для первой страницы"]);
  await expect(card(page, "Спросить студию про шрифт")).toContainText("Заметка на доске");
  await expect(card(page, "Собрать тексты для первой страницы")).toContainText("masha");
  await expect(await titles(page, "In progress")).toHaveText([TURN, "Доска вместо старого оркестратора"]);
  await expect(card(page, TURN)).toContainText("ты, masha");
  await chip(page, "Задачи всех").click();
  await expect(await titles(page, "In progress")).toHaveText([TURN]);
});

test("everybody's cards are narrowed by a person and by a repository, and the address keeps it", async ({ page, core }) => {
  inTeam(core);
  const old = core.above.boards[RELEASE]!.cards.find(({ task }) => task?.number === 12)!;
  old.task = { ...old.task!, repository: "example/site" };
  core.state.settings = { boardView: "team", tasksOf: "all" };
  await page.goto(`${core.url}/board`);
  await expect(await titles(page, "In progress")).toHaveCount(2);
  await filter(page, "masha");
  await expect(chip(page, "masha")).toBeVisible();
  await expect(await titles(page, "In progress")).toHaveCount(2);
  await expect(await titles(page, "Ready")).toHaveCount(0);
  await filter(page, "example/site");
  await expect(await titles(page, "Backlog")).toHaveText(["Собрать тексты для первой страницы"]);
  await expect(await titles(page, "In progress")).toHaveCount(0);
  await page.reload();
  await expect(chip(page, "example/site")).toBeVisible();
  await chip(page, "masha").click();
  await chip(page, "example/site").click();
  await expect(await titles(page, "Ready")).toHaveCount(1);
  // Among one's own there is nobody else to choose.
  await filter(page, "Мои");
  await openFilters(page);
  await expect(page.getByRole("group", { name: "На ком" })).toHaveCount(0);
});

test("whoever has nothing on them finds the boards of their projects all the same", async ({ page, core }) => {
  inTeam(core);
  core.above.mine = { at: new Date().toISOString(), me: "me", boards: [], tasks: [] };
  core.state.settings = { boardView: "team" };
  await page.goto(`${core.url}/board`);
  await expect(boards(page).first()).toHaveText(/^Выпуск 0\.3\s*0/);
  await boards(page).first().click();
  await expect(await titles(page, "In progress")).toHaveText([TURN, "Доска вместо старого оркестратора"]);
});

test("a board that does not come says why, and one that was there stays with its age", async ({ page, core }) => {
  inTeam(core);
  core.state.settings = { boardView: "team" };
  core.failures.push({ request: `GET /api/boards/${RELEASE}`, how: "refuse", problem: "GitHub не успел ответить" });
  await page.goto(`${core.url}/board`);
  const failure = page.getByRole("alert").filter({ hasText: "Доска не пришла" });
  await expect(failure).toContainText("GitHub не успел ответить");
  await failure.getByRole("button", { name: "Повторить" }).click();
  await expect(await titles(page, "In review")).toHaveCount(3);
});

test("without a sign-in there is the way to it, and without boards what is known all the same", async ({ page, core }) => {
  fromAbove(core);
  core.state.settings = { boardView: "team" };
  core.above.mine = { at: new Date().toISOString(), problem: "Программа gh не вошла в GitHub", lacks: "login", repair: "gh auth login --scopes read:project", boards: [], tasks: [] };
  await page.goto(`${core.url}/board`);
  await expect(page.getByRole("main")).toContainText("Программа gh не вошла в GitHub");
  await expect(page.getByRole("main").getByText("gh auth login --scopes read:project")).toBeVisible();
  // Nobody here has anything from GitHub. Whoever presses for it is told all the same, and the board of the chats keeps quiet.
  core.above.mine.quiet = true;
  await page.reload();
  await expect(page.getByRole("main")).toContainText("Программа gh не вошла в GitHub");
  await view(page, "Чаты").check();
  await expect(page.getByRole(wide(page) ? "region" : "tab", { name: /^Очередь/ })).toBeVisible();
  if (!wide(page)) await page.getByRole("tab", { name: /^Очередь/ }).click();
  await expect(page.getByText("Программа gh не вошла в GitHub")).toHaveCount(0);
});

test("in every width the board of the team can be read and pressed", async ({ page, core }) => {
  inTeam(core);
  for (const settings of [{ theme: "light" }, { theme: "dark", tasksOf: "all" }]) {
    core.state.settings = { ...settings, boardView: "team" };
    for (const width of wide(page) ? [1024, 1440] : [320, 393]) {
      await page.setViewportSize({ width, height: 852 });
      await page.goto(`${core.url}/board`);
      await expect(await titles(page, "In review")).toHaveCount(3);
      const { past, sideways } = await pastTheEdge(page);
      expect([...past, ...sideways], `${width}`).toEqual([]);
      if (width < 768) expect(await tooSmall(page), `${width}`).toEqual([]);
    }
    expect(await hindrances(page, "main"), settings.theme).toEqual([]);
  }
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("the board of the team speaks the language of the team, and everything around it English", async ({ page, core }) => {
    await open(page, core);
    await expect(boards(page).first()).toContainText("Release 0.3");
    await column(page, "Ready");
    await card(page, "Shortcut hints").getByRole("button", { name: /^Actions:/ }).click();
    await page.getByRole("menuitem", { name: "Move to “Done”" }).click();
    await expect(page.getByRole("alertdialog", { name: "Move the card on GitHub?" })).toContainText("The whole team will see it.");
  });
});
