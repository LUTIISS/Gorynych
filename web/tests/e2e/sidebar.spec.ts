import type { Page } from "@playwright/test";
import type { Chat } from "../../src/api/types.ts";
import type { MockCore } from "../mock/core.ts";
import { chat, earlier, manyProjects } from "../mock/world.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, messageBox } from "./steps.ts";

const side = (page: Page) => page.getByRole("complementary");
const rows = (page: Page) => side(page).locator("[data-chat]");
const row = (page: Page, title: string) => rows(page).filter({ hasText: title });
const mark = (page: Page, title: string) => row(page, title).locator("[data-status]");
/** It leads to the page of the project, and the arrow before it folds its chats. */
const project = (page: Page, name: string) => side(page).getByRole("link", { name: new RegExp(`^${name}`) });
const arrow = (page: Page, name: string) => side(page).getByRole("button", { name: `Чаты: ${name}` });
/** The names of projects from top to bottom. */
const projectNames = (page: Page) =>
  side(page).getByRole("navigation", { name: "Чаты" }).locator("section h2").allInnerTexts();

test.beforeEach(({ viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has a page of chats instead");
});

/** So many more chats in the first project, each older than the one before. */
function add(core: MockCore, count: number, more: (place: number) => Partial<Chat> = () => ({})) {
  const [claude, , codex] = core.state.accounts;
  for (let place = 1; place <= count; place += 1) {
    const one = chat(`more-${place}`, `Ещё чат ${place}`, [claude!, codex!], {
      updatedAt: earlier(3_600_000 * (place + 1)),
      ...more(place),
    });
    core.state.chats.push(one);
    core.store(one.id, { kind: "answer", text: "Готово." }, one.members[0]!.id);
  }
}

test("every chat says at its left what is going on, for the eye and for the ear", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(mark(page, "Порядок лимитов")).toHaveAttribute("data-status", "waits");
  await expect(row(page, "Порядок лимитов")).toContainText("Codex ждёт ответа");
  await expect(mark(page, "Загрузка видео")).toHaveAttribute("data-status", "works");
  await expect(row(page, "Загрузка видео").getByRole("link")).toHaveAccessibleName(/Claude работает/);
  await expect(mark(page, "Уведомление после")).toHaveAttribute("data-status", "failed");
  await expect(row(page, "Уведомление после").getByRole("link")).toHaveAccessibleName(/Не закончил/);
  await expect(mark(page, "Тексты для трёх")).toHaveAttribute("data-status", "unread");
  await expect(row(page, "Тексты для трёх").getByRole("link")).toHaveAccessibleName(/Есть новое/);
  await expect(mark(page, "Подложка вкладки")).toHaveAttribute("data-status", "quiet");
  await expect(row(page, "Подложка вкладки").locator("time")).toHaveText("6 мин");

  // Titles stand in one line, whatever is going on.
  const starts = await rows(page).locator("[data-status] + span").evaluateAll((all) => all.map((one) => one.getBoundingClientRect().x));
  expect(new Set(starts).size).toBe(1);

  core.actor("video").finish();
  await expect(mark(page, "Загрузка видео")).toHaveAttribute("data-status", "unread");
});

test("an arrow folds the chats of a project, and then its name speaks for them, also after a reload", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const [fold, video] = [arrow(page, "video-editor"), project(page, "video-editor")];
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await fold.click();
  await expect(row(page, "Загрузка видео")).toHaveCount(0);
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  // The mistake inside is stronger than the work that goes on.
  await expect(video.locator("[data-status]")).toHaveAttribute("data-status", "failed");
  await expect(video).toHaveAccessibleName("video-editor внутри есть ошибка 2 чата");
  expect(core.state.settings).toEqual({ folded: ["video-editor"] });
  await page.reload();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await fold.click();
  await expect(row(page, "Загрузка видео")).toBeVisible();
  await expect.poll(() => core.state.settings).toEqual({});

  await side(page).getByRole("button", { name: "Действия с проектом gorynych" }).click();
  await page.getByRole("menuitem", { name: "Свернуть остальные" }).click();
  await expect(rows(page)).toHaveText([/Порядок лимитов/, /Подложка вкладки/]);
});

test("of many chats five are shown, and whatever must not be missed", async ({ page, core }) => {
  add(core, 12, (place) => (place === 9 ? { unread: true, outcome: "done" } : {}));
  await page.goto(`${core.url}/chat/more-11`);
  const titles = [/Подложка/, "Ещё чат 1", "Ещё чат 2", "Ещё чат 3", "Ещё чат 4", "Ещё чат 9", "Ещё чат 11"];
  const own = side(page).locator("section").filter({ has: page.getByRole("link", { name: /^gorynych/ }) });
  await expect(own.locator("[data-chat]")).toHaveCount(titles.length);
  await expect(own.locator("[data-chat] [data-status] + span > span:first-child")).toHaveText(titles);
  await side(page).getByRole("button", { name: "Показать все 13, проект gorynych" }).click();
  await expect(own.locator("[data-chat]")).toHaveCount(13);
  await side(page).getByRole("button", { name: "Свернуть, проект gorynych" }).click();
  await expect(own.locator("[data-chat]")).toHaveCount(titles.length);
  // It is not worth remembering.
  expect(core.sent("PATCH /api/settings")).toHaveLength(0);

  // Read, it is no news any more and has no place among the five. It goes when the pointer has gone.
  await row(page, "Ещё чат 9").getByRole("link").click();
  await expect.poll(() => core.chat("more-9").unread).toBe(false);
  await row(page, "Ещё чат 2").getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Ещё чат 2" })).toBeVisible();
  await page.waitForTimeout(200);
  await expect(own.locator("[data-chat]")).toHaveCount(titles.length);
  await page.mouse.move(900, 400);
  await expect(own.locator("[data-chat]")).toHaveCount(5);
});

test("pinned projects come first, and nothing runs from under the pointer", async ({ page, core }) => {
  await page.goto(`${core.url}/settings`);
  await expect.poll(() => projectNames(page)).toEqual(["Нужен я", "gorynych", "video-editor", "studio-site"]);
  await side(page).getByRole("button", { name: "Действия с проектом studio-site" }).click();
  await page.getByRole("menuitem", { name: "Закрепить" }).click();
  await page.mouse.move(900, 400);
  await expect.poll(() => projectNames(page)).toEqual(["Нужен я", "studio-site\nзакреплён", "gorynych", "video-editor"]);
  expect(core.state.settings).toEqual({ pinned: ["studio-site"] });

  // The hand is on its way to a chat, and just then another project becomes the freshest one.
  await row(page, "Подложка вкладки").hover();
  await page.mouse.move(100, 300, { steps: 3 });
  const before = await rows(page).allInnerTexts();
  core.chat("video").updatedAt = new Date().toISOString();
  core.actor("video").ask({ tool: "Команда", title: "pnpm test", detail: "pnpm test" });
  await expect(mark(page, "Загрузка видео")).toHaveAttribute("data-status", "waits");
  await page.waitForTimeout(200);
  const titles = (all: string[]) => all.map((words) => words.split("\n").find((line) => line.length > 8));
  expect(titles(await rows(page).allInnerTexts())).toEqual(titles(before));
  await page.mouse.move(900, 400);
  await expect.poll(() => projectNames(page)).toEqual(["Нужен я", "studio-site\nзакреплён", "video-editor", "gorynych"]);
  await expect(rows(page).first()).toContainText("Загрузка видео");

  await side(page).getByRole("button", { name: "Действия с проектом studio-site" }).click();
  await page.getByRole("menuitem", { name: "Открепить" }).click();
  await expect.poll(() => core.state.settings).toEqual({});
});

test("a project is shown in the Finder and leaves the list from its own menu", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const menu = side(page).getByRole("button", { name: "Действия с проектом studio-site" });
  await menu.click();
  // There is no Finder to be reached from a browser.
  await expect(page.getByRole("menuitem")).toHaveText([
    "Новый чат",
    "Страница проекта",
    "Из терминала",
    "Подключить папку с контекстом",
    "Закрепить",
    "Свернуть остальные",
    "Убрать из списка",
  ]);
  await page.keyboard.press("Escape");

  core.app = { atLogin: false };
  await page.reload();
  await menu.click();
  await page.getByRole("menuitem", { name: "Показать в Finder" }).click();
  await expect.poll(() => core.sent("POST /api/projects/studio-site/reveal").length).toBe(1);

  await project(page, "studio-site").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Убрать из списка" }).click();
  const question = page.getByRole("alertdialog", { name: "Убрать «studio-site» из списка?" });
  await expect(question).toContainText("Папка на диске и чаты останутся.");
  await question.getByRole("button", { name: "Убрать" }).click();
  await expect(question).toHaveCount(0);
  await expect.poll(() => projectNames(page)).toEqual(["Нужен я", "gorynych", "video-editor", "Проект убран из списка"]);
  await expect(row(page, "Тексты для трёх")).toBeVisible();

  // Nothing can be done with what is not there any more, but it can be folded away like the rest.
  await side(page).getByRole("heading", { name: "Проект убран из списка" }).click({ button: "right" });
  await page.waitForTimeout(200);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await side(page).getByRole("button", { name: "Действия с проектом gorynych" }).click();
  await page.getByRole("menuitem", { name: "Свернуть остальные" }).click();
  await expect(rows(page)).toHaveText([/Порядок лимитов/, /Подложка вкладки/]);
});

test("many projects have a field that narrows them, and one without chats leads to its first", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const field = side(page).getByRole("searchbox", { name: "Проект или чат" });
  await expect(project(page, "gorynych")).toBeVisible();
  await expect(field).toHaveCount(0);
  core.state.projects.push(...manyProjects());
  core.state.settings = { folded: ["video-editor"] };
  await page.reload();
  await field.fill("видео");
  // Found also in what is folded away.
  await expect(rows(page)).toHaveText([/Загрузка видео/]);
  await field.fill("site");
  await expect(rows(page)).toHaveText([/Тексты для трёх/]);
  await field.fill("ракета");
  await expect(side(page).getByText("Ни проекта, ни чата с такими словами.")).toBeVisible();
  await field.press("Escape");
  await expect(field).toHaveValue("");
  await project(page, "Ёлка").hover();
  await side(page).getByRole("link", { name: "Новый чат в проекте Ёлка" }).click();
  await expect(page).toHaveURL(new RegExp("/new\\?project="));
  await expect(page.getByRole("combobox", { name: "Проект" })).toHaveText("Ёлка");
});

/** The chat comes only when it is told to. */
async function lateChat(page: Page) {
  let comes = () => {};
  const isWanted = new Promise<void>((done) => (comes = done));
  await page.route("**/assets/chat-*.js", async (route) => {
    await isWanted;
    await route.continue();
  });
  return comes;
}

test("whoever goes through the list with the keys while the chat is still coming stays there, and a chat that was chosen has its field", async ({ page, core }) => {
  const comes = await lateChat(page);
  await page.goto(`${core.url}/chat/safari`);
  const find = side(page).getByRole("button", { name: "Найти" });
  await expect(rows(page).first()).toBeVisible();
  await find.focus();
  comes();
  await expect(messageBox(page)).toBeVisible();
  await expect(find).toBeFocused();
  const video = side(page).getByRole("link", { name: /Загрузка видео/ });
  await video.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${core.url}/chat/video`);
  await expect(messageBox(page)).toBeFocused();
});

test("whoever types into the list while the chat is still coming goes on typing there", async ({ page, core }) => {
  core.state.projects.push(...manyProjects());
  const field = side(page).getByRole("searchbox", { name: "Проект или чат" });
  const comes = await lateChat(page);
  await page.goto(`${core.url}/chat/safari`);
  await field.click();
  await page.keyboard.type("ви");
  comes();
  await expect(messageBox(page)).toBeVisible();
  await page.keyboard.type("део");
  await expect(field).toHaveValue("видео");
  await expect(rows(page)).toHaveText([/Загрузка видео/]);
});

test("on the page of all chats one field looks through them, and no row runs from the pointer when the other comes back", async ({ page, core }) => {
  core.state.projects.push(...manyProjects());
  await page.goto(`${core.url}/chat/video`);
  const field = side(page).getByRole("searchbox", { name: "Проект или чат" });
  await field.fill("видео");
  await expect(rows(page)).toHaveText([/Загрузка видео/]);
  await side(page).getByRole("link", { name: "Все чаты" }).click();
  await expect(page.getByRole("main").getByRole("searchbox")).toBeVisible();
  await expect(field).toHaveCount(0);
  // What was looked for there is not hidden behind a field that is not seen.
  const safari = row(page, "Подложка вкладки");
  await expect(safari).toBeVisible();

  const before = await boxOf(safari);
  await safari.getByRole("link").click();
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
  expect(await boxOf(safari)).toEqual(before);
  await page.mouse.move(700, 300);
  await expect(field).toHaveValue("видео");
});

test("the list of chats is pulled wider by its edge, keeps it, and two presses give the usual width back", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const edge = page.getByRole("separator", { name: "Ширина панели" });
  const width = async () => (await boxOf(side(page))).width;
  expect(await width()).toBe(280);
  const { x, width: thick } = await boxOf(edge);
  await page.mouse.move(x + thick / 2, 300);
  await page.mouse.down();
  await page.mouse.move(x + thick / 2 + 60, 300, { steps: 4 });
  expect(await width()).toBe(340);
  // No wider than the chat can bear, however far the hand goes.
  await page.mouse.move(x + 700, 300, { steps: 4 });
  await page.mouse.up();
  expect(await width()).toBe(420);
  await expect.poll(() => core.state.settings).toEqual({ sidebar: 420 });
  await edge.press("ArrowLeft");
  await expect.poll(width).toBe(404);
  await page.reload();
  await expect.poll(width).toBe(404);
  await edge.dblclick();
  await expect.poll(width).toBe(280);
  await expect.poll(() => core.state.settings).toEqual({});
});

test("the pages of the system stand in one row, each with a name", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const links = side(page).getByRole("navigation", { name: "Система" }).getByRole("link");
  expect(await links.evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")))).toEqual([
    "Доска",
    "Подписки",
    "Проекты",
    "Скиллы",
    "Телефон и доступ",
    "Настройки",
  ]);
  const tops = await links.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  await links.last().hover();
  await expect(page.getByRole("tooltip", { name: "Настройки" })).toBeAttached();
  // Those who listen have heard the name already.
  await expect(links.last()).toHaveAccessibleDescription("");
});

test("the row of the open chat is always in sight, however one has come there", async ({ page, core }) => {
  add(core, 40);
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto(`${core.url}/chat/safari`);
  await project(page, "gorynych").waitFor();
  await side(page).getByRole("button", { name: /^Показать все/ }).first().click();
  const list = side(page).getByRole("navigation", { name: "Чаты" });
  const before = await list.evaluate((view) => view.scrollTop);
  await page.evaluate(() => history.pushState(null, "", "/chat/more-38"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ещё чат 38");
  await expect(row(page, "Ещё чат 38")).toBeInViewport({ ratio: 1 });
  expect(await list.evaluate((view) => view.scrollTop)).toBeGreaterThan(before);

  // One that is in sight already does not make the list move.
  const now = await list.evaluate((view) => view.scrollTop);
  await row(page, "Ещё чат 37").getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ещё чат 37");
  expect(await list.evaluate((view) => view.scrollTop)).toBe(now);

  // Folded away, the project still shows where one is.
  await page.evaluate(() => history.pushState(null, "", "/chat/cases"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Тексты для трёх кейсов на сайт");
  await arrow(page, "studio-site").click();
  await expect(arrow(page, "studio-site")).toHaveAttribute("aria-expanded", "false");
  await expect(row(page, "Тексты для трёх")).toHaveCount(1);
  await page.evaluate(() => history.pushState(null, "", "/chat/video"));
  await expect(row(page, "Тексты для трёх")).toHaveCount(0);
});

test("a list opens as it was left, and a press on it from itself shows all of it again", async ({ page, core }) => {
  const [toChats, toBoard] = [side(page).getByRole("link", { name: "Все чаты" }), side(page).getByRole("link", { name: "Доска" })];
  const search = () => new URL(page.url()).search;
  await page.goto(`${core.url}/chats?project=studio-site`);
  await expect(page.getByRole("main").locator("[data-chat]")).not.toHaveCount(0);
  await row(page, "Тексты для трёх").getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Тексты для трёх кейсов на сайт");
  await toChats.click();
  await expect.poll(search).toBe("?project=studio-site");
  await toChats.click();
  await expect.poll(search).toBe("");

  // The board has a choice of its own. The archive was looked into for one thing, and the list is no archive afterwards.
  await page.goto(`${core.url}/board?project=studio-site`);
  await side(page).getByRole("link", { name: "Архив" }).click();
  await expect.poll(search).toBe("?tab=archive");
  await toBoard.click();
  await expect.poll(search).toBe("?project=studio-site");
  await toChats.click();
  await expect.poll(search).toBe("");
});

test("who waits is never out of sight: further down their number stands over the list, and a press on it leads back to them", async ({ page, core }) => {
  add(core, 40);
  await page.goto(`${core.url}/chat/safari`);
  const list = side(page).getByRole("navigation", { name: "Чаты" });
  const face = side(page).getByRole("radio", { name: /^Чаты/ });
  await expect(list.getByRole("heading", { name: "Нужен я" })).toBeInViewport();
  await expect(face).toHaveAccessibleName("Чаты");
  // The list goes to the chat that was opened from elsewhere, and away from them.
  await side(page).getByRole("button", { name: /^Показать все/ }).first().click();
  await page.evaluate(() => history.pushState(null, "", "/chat/more-38"));
  await expect(row(page, "Ещё чат 38")).toBeInViewport({ ratio: 1 });
  await expect(list.getByRole("heading", { name: "Нужен я" })).not.toBeInViewport();
  await expect(face).toHaveAccessibleName("Чаты 1 чат ждёт ответа");
  await face.click();
  await expect(list.getByRole("heading", { name: "Нужен я" })).toBeInViewport();
  await expect(face).toHaveAccessibleName("Чаты");
  await expect(page).toHaveURL(`${core.url}/chat/more-38`);
});
