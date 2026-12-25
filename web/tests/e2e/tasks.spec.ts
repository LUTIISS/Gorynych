import type { Page } from "@playwright/test";
import { fromAbove, inTeam } from "../mock/from-above.ts";
import { word } from "../mock/language.ts";
import { hindrances, pastTheEdge, tooSmall } from "./checks.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, chip, chips, filter, filterOption, openFilters } from "./steps.ts";

// Tasks of the person among those of their team: whose they are, where they stand on the board of the team, and what is
// said when they do not come.

/** The queue of the board, where tasks stand that no chat has taken. A phone shows it when it is gone to. */
async function queue(page: Page) {
  const name = word("Очередь", "Queue");
  if (isWide(page.viewportSize()?.width)) return page.getByRole("region", { name: new RegExp(`^${name}, \\d+$`) });
  await page.getByRole("tab", { name }).click();
  // On its way it must not be touched: whoever does that stops it, as a finger would.
  const panel = page.getByRole("tabpanel", { name });
  await expect.poll(async () => Math.round((await boxOf(panel)).x)).toBe(0);
  return panel;
}
const cards = async (page: Page) => (await queue(page)).getByRole("listitem");
const card = (page: Page, title: string) => page.locator("[data-card]").filter({ hasText: title });
const titles = async (page: Page) => (await cards(page)).locator("> p:first-child");
const part = (page: Page) => page.getByRole("region", { name: word("Задачи", "Tasks"), exact: true });

const REVIEW = "Сводка умеет сворачиваться";
const TURN = "Страница дёргается при повороте iPad";
const HINTS = "Подсказки клавиш плохо видно в светлой теме";
const HEADLINE = "Заголовок на первом экране";
const TEXTS = "Собрать тексты для первой страницы";
const MARKDOWN = "Экспорт переписки в Markdown";

test("the board begins with what is on the person, from every repository, and says where each task stands", async ({ page, core }) => {
  inTeam(core);
  await page.goto(`${core.url}/board`);
  // Whoever waits for a review comes first. What has a chat is on the board as that chat.
  await expect(await titles(page)).toHaveText([REVIEW, TURN, HINTS, HEADLINE]);
  await expect(card(page, REVIEW)).toContainText("Ждёт твоего ревью");
  await expect(card(page, TURN)).toContainText("In progress");
  await expect(card(page, HINTS)).toContainText("Ready");
  // In the words of the team, whatever language they are in, and with the name of a repository that has no folder here.
  await expect(card(page, HEADLINE)).toContainText("В работе");
  await expect(card(page, HEADLINE)).toContainText("studio/landing");
  await expect(chips(page)).toHaveCount(0);
  // One question for all of it.
  expect(core.sent("GET /api/tasks")).toHaveLength(1);
  expect(core.sent("GET /api/projects/gorynych/tasks")).toHaveLength(0);
});

test("a chat shows the number of its task, where that stands, and how far its pull request is", async ({ page, core }) => {
  inTeam(core);
  await page.goto(`${core.url}/board`);
  if (!isWide(page.viewportSize()?.width)) await page.getByRole("tab", { name: "Готово" }).click();
  // The state is the one of the pull request that closes the issue, and that one has no card of its own beside the chat.
  await expect(card(page, "Подложка вкладки растягивается в Safari")).toContainText(/#18.*In review.*Можно вливать/);
  await expect(card(page, "Подложка вкладки растягивается в Safari")).not.toContainText("#31");
});

test("a press shows the tasks of everybody and whose they are, and every device remembers it", async ({ page, core, browser }) => {
  inTeam(core);
  await page.goto(`${core.url}/board`);
  await expect(await titles(page)).toHaveCount(4);
  await filter(page, "Все");
  await expect(await titles(page)).toHaveText([TURN, HINTS, TEXTS, MARKDOWN]);
  await expect(card(page, TURN)).toContainText("ты, masha");
  await expect(card(page, TEXTS)).toContainText("masha");
  await expect(card(page, MARKDOWN)).not.toContainText("masha");
  await expect(chip(page, "Задачи всех")).toBeVisible();
  await expect.poll(() => core.state.settings.tasksOf).toBe("all");

  const other = await browser.newContext({ storageState: await page.context().storageState() });
  const second = await other.newPage();
  await second.goto(`${core.url}/board`);
  await expect(chip(second, "Задачи всех")).toBeVisible();
  await other.close();

  // Out of sight for a while, and whose they were is not forgotten.
  await filter(page, "Не показывать");
  await expect(await titles(page)).toHaveCount(0);
  await chip(page, "Без задач GitHub").click();
  await expect(chips(page)).toHaveText(["Задачи всех"]);

  // Taken away, it is the own ones again.
  await chip(page, "Задачи всех").click();
  await expect(await titles(page)).toHaveText([REVIEW, TURN, HINTS, HEADLINE]);
  await openFilters(page);
  await expect(filterOption(page, "Мои")).toHaveAttribute(isWide(page.viewportSize()?.width) ? "aria-checked" : "aria-pressed", "true");
});

test("whoever has nothing on them sees what there is, until they want only their own", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/board`);
  await expect(await titles(page)).toHaveCount(4);
  await filter(page, "Мои");
  await expect(await queue(page)).toContainText("На тебе задач нет.");
  await (await queue(page)).getByRole("button", { name: "Показать все" }).click();
  await expect(await titles(page)).toHaveCount(4);
});

test("a task from a repository without a folder here begins a chat, and the project is chosen there", async ({ page, core }) => {
  inTeam(core);
  await page.goto(`${core.url}/board`);
  await queue(page);
  await card(page, HEADLINE).getByRole("button", { name: /^Начать чат/ }).click();
  await expect(page).toHaveURL(`${core.url}/new`);
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue(
    `Возьми задачу #5: ${HEADLINE}\nhttps://github.com/studio/landing/issues/5`,
  );
});

test("tasks are on the board also when there is not a single chat yet", async ({ page, core }) => {
  inTeam(core);
  core.state.chats = [];
  await page.goto(`${core.url}/board`);
  await expect(await titles(page)).toHaveCount(4);
});

test("by project a repository without a folder here has a row of its own", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no rows");
  inTeam(core);
  await page.goto(`${core.url}/board?by=project`);
  await expect(page.getByRole("region", { name: "gorynych", exact: true }).getByText(TURN)).toBeVisible();
  const row = page.getByRole("region", { name: "studio/landing", exact: true });
  await expect(row.getByRole("listitem")).toHaveCount(1);
  await expect(row).toContainText(HEADLINE);
});

test("what is missing is said where the tasks would be, with the command that helps", async ({ page, core, isMobile }) => {
  const problem = "Программа gh не вошла в GitHub";
  core.above.mine = { at: new Date().toISOString(), problem, lacks: "login", repair: "gh auth login", boards: [], tasks: [] };
  await page.goto(`${core.url}/board`);
  await expect((await queue(page)).getByRole("status").filter({ hasText: problem })).toBeVisible();
  await expect((await queue(page)).getByText("gh auth login", { exact: true })).toBeVisible();
  if (!isMobile) {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await (await queue(page)).getByRole("button", { name: "Скопировать команду" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("gh auth login");
  }
  // Whoever does not want tasks here is not told about them either.
  await filter(page, "Не показывать");
  await expect(page.getByText(problem)).toHaveCount(0);
  await expect(chip(page, "Без задач GitHub")).toBeVisible();
});

test("the sign-in to GitHub is a code right here, and then the tasks are there", async ({ page, core }) => {
  core.above.mine = { at: new Date().toISOString(), problem: "Программа gh не вошла в GitHub", lacks: "login", repair: "gh auth login --scopes read:project", boards: [], tasks: [] };
  await page.goto(`${core.url}/board`);
  await (await queue(page)).getByRole("button", { name: "Войти в GitHub" }).click();
  const dialog = page.getByRole("dialog", { name: "Вход в GitHub" });
  await expect(dialog.getByText("Готовлю вход на Mac")).toBeVisible();
  await expect(dialog).toContainText("Вход хранит она сама.");
  const { id } = core.logins[0]!;
  core.setLogin(id, { step: "show_code", url: "https://github.com/login/device", userCode: "ABCD-1234" });
  await expect(dialog.getByText("ABCD-1234")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Открыть страницу" })).toHaveAttribute("href", "https://github.com/login/device");
  inTeam(core);
  core.setLogin(id, { step: "done" });
  await expect(dialog.getByText("Вход выполнен")).toBeVisible();
  await dialog.getByRole("button", { name: "Готово" }).click();
  await expect(await titles(page)).toHaveCount(4);

  // Later the right to read boards is missing. That is another sign-in, and it can fail.
  Object.assign(core.above.mine!, { problem: "Статусы не видны: у программы gh нет права читать доски", lacks: "boards", repair: "gh auth refresh --scopes read:project" });
  await page.reload();
  await (await queue(page)).getByRole("button", { name: "Разрешить читать доски" }).click();
  await expect(dialog.getByText("Готовлю вход на Mac")).toBeVisible();
  core.setLogin(core.logins[0]!.id, { step: "failed", problem: "access_denied" });
  await expect(dialog.getByRole("alert")).toContainText("access_denied");
  await dialog.getByRole("button", { name: "Попробовать ещё раз" }).click();
  await expect(dialog.getByText("Готовлю вход на Mac")).toBeVisible();
  await dialog.getByRole("button", { name: "Отменить вход" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => core.logins).toEqual([]);
});

test("without the right to read boards the tasks come, and nobody is reminded of it for ever", async ({ page, core }) => {
  inTeam(core);
  const blind = { problem: "Статусы не видны: у программы gh нет права читать доски", lacks: "boards", repair: "gh auth refresh --scopes read:project" } as const;
  Object.assign(core.above.mine!, blind);
  Object.assign(core.above.tasks.gorynych!, blind);
  await page.goto(`${core.url}/board`);
  await expect(await titles(page)).toHaveCount(4);
  await expect(await queue(page)).toContainText(blind.repair);
  await (await queue(page)).getByRole("button", { name: "Не напоминать" }).click();
  await expect(page.getByText(blind.repair)).toHaveCount(0);
  await page.reload();
  await expect(await titles(page)).toHaveCount(4);
  await expect(page.getByText(blind.repair)).toHaveCount(0);
  // On the page of the project it can still be found, below the tasks.
  await page.goto(`${core.url}/project/gorynych`);
  await expect(part(page)).toContainText(blind.repair);
});

test("without a connection the last tasks stay, with a word about it", async ({ page, core }) => {
  inTeam(core);
  core.above.mine!.problem = "Нет связи с GitHub";
  await page.goto(`${core.url}/board`);
  await expect(await titles(page)).toHaveCount(4);
  await expect((await queue(page)).getByRole("status").filter({ hasText: "Нет связи с GitHub" })).toBeVisible();
});

test("the page of a project has the same choice, with how many there are", async ({ page, core }) => {
  inTeam(core);
  await page.goto(`${core.url}/project/gorynych`);
  const choice = part(page).getByRole("radiogroup", { name: "Чьи задачи" });
  await expect(choice.getByRole("radio", { name: "Мои, 5" })).toBeChecked();
  const pulls = part(page).getByRole("list", { name: "Пул-реквесты" }).locator("> li");
  await expect(pulls).toHaveCount(2);
  await expect(pulls.nth(0)).toContainText("Ждёт твоего ревью");
  await expect(pulls.nth(1)).toContainText("In review");
  await expect(part(page)).toContainText("GitHub, me,");
  await choice.getByRole("radio", { name: "Все, 9" }).check();
  await expect(pulls).toHaveCount(4);
  await expect(pulls.filter({ hasText: "Самый заполненный аккаунт" })).toContainText("masha");
  await expect.poll(() => core.state.settings.tasksOf).toBe("all");

  // Nothing of it is theirs, and still they see that there is more.
  core.above.tasks.gorynych!.tasks.forEach((task) => Object.assign(task, { mine: undefined, asked: undefined }));
  core.state.settings = { tasksOf: "mine" };
  await page.reload();
  await expect(part(page)).toContainText("На тебе задач нет.");
  await part(page).getByRole("radio", { name: "Мои, 0" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(pulls).toHaveCount(4);
  // There is nothing to choose any more, and still the keyboard has not lost its place.
  await expect(part(page).getByRole("radio", { name: "Все, 9" })).toBeFocused();
});

test("in every width the tasks can be read and pressed", async ({ page, core }) => {
  inTeam(core);
  for (const settings of [{ theme: "light" }, { theme: "dark", tasksOf: "all" }]) {
    core.state.settings = settings;
    for (const width of isWide(page.viewportSize()?.width) ? [1024, 1440] : [320, 393]) {
      await page.setViewportSize({ width, height: 852 });
      for (const path of ["/board", "/project/gorynych"]) {
        await page.goto(core.url + path);
        await expect(path === "/board" ? await titles(page) : part(page).getByRole("listitem").first()).not.toHaveCount(0);
        const { past, sideways } = await pastTheEdge(page);
        expect([...past, ...sideways], `${path} at ${width}`).toEqual([]);
        if (width < 768) expect(await tooSmall(page), `${path} at ${width}`).toEqual([]);
      }
    }
    expect(await hindrances(page, "main"), settings.theme).toEqual([]);
  }
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("the same is said about the tasks of a team", async ({ page, core }) => {
    inTeam(core);
    await page.goto(`${core.url}/board`);
    await expect(await titles(page)).toHaveCount(4);
    await expect(card(page, "The overview can be folded")).toContainText("Waiting for your review");
    await filter(page, "Everyone’s");
    await expect(card(page, "The page jumps when the iPad rotates")).toContainText("you, masha");
    await page.goto(`${core.url}/project/gorynych`);
    await expect(part(page).getByRole("radio", { name: "Everyone’s, 9" })).toBeChecked();
  });
});
