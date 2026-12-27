import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { someReplies } from "../mock/replies.ts";
import { expect, test } from "./setup.ts";
import { askWhy, boxOf, messageBox, messages, nextWords as row, reply as bubble, send, sendButton } from "./steps.ts";

const words = (page: Page) => row(page).locator("[data-bubble]");
/** What a press on it does is said to those who do not see its sign. */
const goesAtOnce = /Отправится сразу|One press sends it/;
const goesIntoField = /Сначала встанет в поле|Goes into the field first/;

/** Somebody who has used it for weeks, and has long seen where these come from. */
function learned(core: MockCore) {
  core.replies.learned = someReplies();
  core.state.settings = { metReplies: true };
}

/** The small clock before the words. On a phone it can only be seen. */
const sign = (page: Page, name: string) =>
  row(page).getByRole("button", { name: word(`Откуда это: ${name}`, `Where this comes from: ${name}`) });

const said = (core: MockCore) =>
  core.sent("POST /api/chats/safari/messages").map(({ body }) => [body.text, body.offered] as [string, true | undefined]);

test("what the person often says stands first, says why, and can be kept or sent away", async ({ page, core, isMobile }) => {
  learned(core);
  await page.goto(`${core.url}/chat/safari`);
  // "Дальше" is what this person says for "Продолжай", and both would be the same twice.
  const all = ["Запушь", "Проверь на телефоне", "Дальше", "Что осталось?"];
  await expect(words(page)).toHaveText(all);
  const menu = page.getByRole("menu");
  if (isMobile) {
    await askWhy(page, "Запушь");
    // A finger that holds a bubble wants its menu, and not its letters.
    expect(await page.evaluate(() => getSelection()?.toString())).toBe("");
  } else {
    await sign(page, "Запушь").hover();
    await expect(page.getByRole("tooltip")).toHaveText("Ты часто так пишешь: 14 раз, обычно после коммита");
    await sign(page, "Запушь").click();
  }
  await expect(menu).toContainText("Ты часто так пишешь: 14 раз, обычно после коммита");
  await menu.getByRole("menuitem", { name: "Больше не предлагать" }).click();
  await expect(words(page)).toHaveText(["Проверь на телефоне", "Дальше", "Что осталось?"]);
  await expect(page.getByText("«Запушь» больше не предлагается")).toBeVisible();
  expect(core.sent("PATCH /api/replies").at(-1)!.body).toEqual({ do: "never", words: "Запушь" });
  // By mistake. It comes back at the end, because the others have their places.
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(words(page)).toHaveText(["Проверь на телефоне", "Дальше", "Что осталось?", "Запушь"]);

  await askWhy(page, "Дальше");
  await menu.getByRole("menuitem", { name: "Оставить" }).click();
  // In the place of "Продолжай", which means the same.
  await expect.poll(() => core.state.settings.bubbles).toEqual(["Дальше", "Что осталось?"]);
  // It stays where it is, and is one of the person's own from now on.
  await expect(words(page)).toHaveText(["Проверь на телефоне", "Дальше", "Что осталось?", "Запушь"]);
  await expect(sign(page, "Дальше")).toHaveCount(0);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect.poll(() => core.state.settings.bubbles).toBeUndefined();
});

test("after a choice in the menu one goes on writing at once", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone would bring its keyboard up");
  learned(core);
  await page.goto(`${core.url}/chat/safari`);
  await askWhy(page, "Дальше");
  await page.getByRole("menuitem", { name: "Больше не предлагать" }).click();
  await expect(messageBox(page)).toBeFocused();
});

test("the first time its sign says in words what it means, and never again", async ({ page, core }) => {
  core.replies.learned = someReplies();
  await page.goto(`${core.url}/chat/safari`);
  const why = row(page).getByText("Ты часто так пишешь:", { exact: true });
  await expect(why).toHaveCount(1);
  await expect(why).toBeVisible();
  await expect.poll(() => core.state.settings.metReplies).toBe(true);
  // Nothing moves in the row, also when it has been read.
  await expect(why).toBeVisible();
  await page.reload();
  await expect(words(page).first()).toHaveText("Запушь");
  await expect(why).toHaveCount(0);
});

test("what deletes, publishes or pays is never sent by one press", async ({ page, core, isMobile }) => {
  learned(core);
  core.setMember(core.actor("safari", 0).id, { suggestion: "Удали старые снимки" });
  await page.goto(`${core.url}/chat/safari`);
  await expect(words(page)).toHaveText(["Запушь", "Удали старые снимки", "Проверь на телефоне", "Дальше"]);
  await expect(bubble(page, "Дальше")).toHaveAccessibleDescription(goesAtOnce);
  await expect(bubble(page, "Запушь")).toHaveAccessibleDescription(goesIntoField);
  await expect(bubble(page, "Удали старые снимки")).toHaveAccessibleDescription(goesIntoField);
  if (isMobile) await bubble(page, "Запушь").click();
  else {
    await messageBox(page).click();
    await page.keyboard.press("ArrowUp");
    await expect(bubble(page, "Запушь")).toBeFocused();
    await page.keyboard.press("Enter");
  }
  await expect(messageBox(page)).toHaveValue("Запушь");
  expect(said(core)).toEqual([]);
  await sendButton(page).click();
  await expect(messages(page).last()).toContainText("Запушь");
  // The Mac learns nothing from a press about how the person talks.
  expect(said(core)).toEqual([["Запушь", true]]);
});

test("nothing here is a quick yes to a question about deleting", async ({ page, core }) => {
  learned(core);
  const claude = core.actor("safari", 0);
  core.onTurn = () => {};
  await page.goto(`${core.url}/chat/safari`);
  await send(page, "Разбери снимки");
  core.actor("safari", 1).finish();
  claude.say("Нашёл 40 старых снимков. Удалить их?");
  claude.finish();
  await expect(bubble(page, "Дальше")).toHaveAccessibleDescription(goesIntoField);
  await bubble(page, "Дальше").click();
  await expect(messageBox(page)).toHaveValue("Дальше");
  expect(said(core)).toHaveLength(1);
});

test("the Mac hears what was offered and what was typed", async ({ page, core }) => {
  learned(core);
  core.onTurn = (member) => member.finish();
  await page.goto(`${core.url}/chat/safari`);
  await bubble(page, "Дальше").click();
  await expect(messages(page).last()).toContainText("Дальше");
  await askWhy(page, "Проверь на телефоне");
  await page.getByRole("menuitem", { name: "Изменить перед отправкой" }).click();
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.type(" ещё раз");
  await sendButton(page).click();
  await expect.poll(() => said(core)).toEqual([
    ["Дальше", true],
    ["Проверь на телефоне ещё раз", undefined],
  ]);
});

test("nothing moves in the row when the proposal of the program comes later", async ({ page, core }) => {
  learned(core);
  await page.goto(`${core.url}/chat/safari`);
  await send(page, "Почини подложку");
  const [claude, codex] = [core.actor("safari", 0), core.actor("safari", 1)];
  // Only whoever has seen it at work waits for its proposal.
  await expect(page.getByRole("button", { name: /^Остановить/ }).first()).toBeVisible();
  codex.finish();
  claude.say("Готово.");
  claude.finish();
  const before = ["Запушь", "Проверь на телефоне", "Дальше"];
  await expect(words(page)).toHaveText(before);
  const places = await Promise.all(before.map((name) => boxOf(bubble(page, name))));
  claude.suggest("Сделай снимок");
  await expect(words(page)).toHaveText([...before, "Сделай снимок"]);
  expect(await Promise.all(before.map((name) => boxOf(bubble(page, name))))).toEqual(places);
});

test("a slow Mac is waited for, and without an answer there is the row as it always was", async ({ page, core }) => {
  learned(core);
  const letGo = core.hold("GET /api/chats/safari/replies");
  await page.goto(`${core.url}/chat/safari`);
  await expect.poll(() => core.sent("GET /api/chats/safari/replies").length).toBe(1);
  await page.waitForTimeout(100);
  // Whatever stood there would have to move when the words of the person come.
  await expect(row(page)).toHaveCount(0);
  letGo();
  await expect(words(page).first()).toHaveText("Запушь");

  // Not a broken connection: Safari tries such a request once more by itself.
  core.failures.push({ request: "GET /api/chats/safari/replies", how: "refuse", problem: "Память занята" });
  await page.reload();
  await expect(words(page)).toHaveText(["Продолжай", "Что осталось?"]);
});

test("a new chat offers what the person often begins with, and only puts it into the field", async ({ page, core }) => {
  learned(core);
  const begin = "Прочитай задачу и скажи, как ты её понял";
  await page.goto(`${core.url}/new?project=gorynych`);
  await expect(words(page)).toHaveText([begin]);
  await bubble(page, begin).click();
  const field = page.getByRole("textbox", { name: "С чего начать" });
  await expect(field).toHaveValue(begin);
  await expect(row(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(messages(page)).toHaveCount(1);
  await expect(messages(page)).toContainText(begin);
  const { id } = core.state.chats.at(-1)!;
  expect(core.sent(`POST /api/chats/${id}/messages`).map(({ body }) => body.offered)).toEqual([true]);
});

test("whoever has no such habit sees the form of a new chat as it was", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await expect.poll(() => core.sent("GET /api/projects/gorynych/replies").length).toBe(1);
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toBeVisible();
  await expect(row(page)).toHaveCount(0);
});

test.describe("in the settings", () => {
  const list = (page: Page) => page.getByRole("list", { name: word("Из твоих сообщений", "From your messages") });
  const own = (page: Page) => page.getByRole("list", { name: word("Твои быстрые ответы", "Your quick replies") });

  test("everything that was found can be kept, removed and forgotten, and taken back", async ({ page, core }) => {
    learned(core);
    await page.goto(`${core.url}/settings/replies`);
    const found = list(page).getByRole("listitem");
    await expect(found).toHaveCount(5);
    await expect(found.first()).toContainText("14 раз, обычно после коммита");
    await expect(found.last()).toContainText("Придумано по твоим сообщениям");

    await found.first().getByRole("button", { name: "Оставить: Запушь" }).click();
    await expect(found).toHaveCount(4);
    // Before ours, which nobody has chosen.
    await expect(own(page).getByRole("textbox", { name: "Быстрый ответ 1" })).toHaveValue("Запушь");
    await page.getByRole("button", { name: "Вернуть", exact: true }).click();
    await expect(found).toHaveCount(5);
    await expect(own(page).getByRole("textbox")).toHaveCount(2);

    await list(page).getByRole("button", { name: "Больше не предлагать: Проверь на телефоне" }).press("Enter");
    await expect(found).toHaveCount(4);
    // The hand on the keyboard goes on with the next one.
    await expect(list(page).getByRole("button", { name: "Больше не предлагать: Дальше" })).toBeFocused();

    await page.getByRole("button", { name: "Забыть всё" }).click();
    await expect(page.getByText("Пока ничего не набралось.")).toBeVisible();
    await page.getByRole("button", { name: "Вернуть", exact: true }).click();
    await expect(found).toHaveCount(4);
  });

  test("a list that does not come says so and can be asked for again", async ({ page, core }) => {
    learned(core);
    core.failures.push({ request: "GET /api/replies", how: "refuse", problem: "Память занята" });
    await page.goto(`${core.url}/settings/replies`);
    await expect(page.getByRole("alert")).toContainText("Список не загрузился. Память занята");
    await page.getByRole("alert").getByRole("button", { name: "Повторить" }).click();
    await expect(list(page).getByRole("listitem")).toHaveCount(5);
  });

  test("the switch ends all of it", async ({ page, core }) => {
    learned(core);
    await page.goto(`${core.url}/settings/replies`);
    await expect(list(page)).toBeVisible();
    await page.getByRole("switch", { name: /^Предлагать, что сказать дальше/ }).click();
    await expect(list(page)).toHaveCount(0);
    await expect.poll(() => core.state.settings.suggest).toBe(false);
    await page.goto(`${core.url}/chat/safari`);
    await expect(words(page)).toHaveText(["Продолжай", "Что осталось?"]);
    expect(core.sent("GET /api/chats/safari/replies")).toHaveLength(0);
  });
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("the words of the person come with their reason and their settings", async ({ page, core }) => {
    core.replies.learned = someReplies();
    await page.goto(`${core.url}/chat/safari`);
    await expect(words(page)).toHaveText(["Push it", "Check it on a phone", "Go on", "What is left?"]);
    await expect(row(page).getByText("You often write this:", { exact: true })).toBeVisible();
    await expect(bubble(page, "Go on")).toHaveAccessibleDescription(goesAtOnce);
    await expect(bubble(page, "Push it")).toHaveAccessibleDescription(goesIntoField);
    await askWhy(page, "Push it");
    await expect(page.getByRole("menu")).toContainText("You often write this: 14 times, usually after a commit");
    await page.getByRole("menuitem", { name: "Keep" }).click();
    await expect(page.getByText("“Push it” is one of your quick replies now")).toBeVisible();
    await page.goto(`${core.url}/settings/replies`);
    await expect(page.getByRole("list", { name: "From your messages" }).getByRole("listitem")).toHaveCount(4);
    await expect(page.getByRole("list", { name: "Your quick replies" }).getByRole("textbox")).toHaveCount(3);
  });
});
