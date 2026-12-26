import type { Page } from "@playwright/test";
import type { Repeat } from "../../src/api/types.ts";
import type { MockCore } from "../mock/core.ts";
import { expect, isWide, test } from "./setup.ts";
import { filter, messageBox, messages, sendButton } from "./steps.ts";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Расписание" });
const row = (page: Page, chat: string) => page.locator(`[data-chat=${chat}]`).last();

/** One that is there already. */
function repeats(core: MockCore, chatId: string, more: Partial<Repeat> = {}) {
  const one: Repeat = {
    id: `repeat-${chatId}`,
    chatId,
    text: "Прогони тесты",
    to: [core.chat(chatId).members[0]!.id],
    rule: { kind: "every", minutes: 180 },
    on: true,
    next: new Date(Date.now() + 180 * 60_000).toISOString(),
    ...more,
  };
  core.state.repeats.push(one);
  return one;
}

test("a chat gets something to hear every working day, and shows it with a small clock", async ({ page, core, viewport }) => {
  await page.goto(isWide(viewport?.width) ? `${core.url}/chat/safari` : `${core.url}/chats`);
  await page.getByRole("button", { name: /^Действия: Подложка вкладки/ }).last().click();
  await page.getByRole("menuitem", { name: "По расписанию" }).click();
  await expect(dialog(page)).toContainText("Подложка вкладки растягивается в Safari");
  const begin = dialog(page).getByRole("button", { name: "Сохранить", exact: true });
  await expect(begin).toBeDisabled();
  await dialog(page).getByRole("textbox", { name: "Что говорить" }).fill("Прогони тесты");
  const whom = dialog(page).getByRole("group", { name: "Кому" });
  await whom.getByRole("button", { name: "Claude" }).click();
  await dialog(page).getByLabel("Время").fill("07:45");
  await expect(dialog(page).getByRole("status")).toHaveText(/^Скажет: .+ в 07:45$/);
  const days = dialog(page).getByRole("group", { name: "Дни" });
  await expect(days.getByRole("button", { pressed: true })).toHaveCount(5);
  await days.getByRole("button", { name: "Пятница" }).click();
  await begin.click();
  await expect(dialog(page)).toHaveCount(0);
  const codex = core.chat("safari").members[1]!.id;
  expect(core.sent("POST /api/repeats")[0]!.body).toEqual({
    chatId: "safari",
    text: "Прогони тесты",
    to: [codex],
    rule: { kind: "at", time: "07:45", days: [1, 2, 3, 4] },
    on: true,
  });
  // It stands where one looks for it, and says when.
  await expect.poll(() => chatsOf(page, "По расписанию")).toEqual(["safari"]);
  await expect(row(page, "safari")).toContainText(/Скажет: .+ в \d\d:45/);

  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("button", { name: /^Повторяется: Пн, вт, ср, чт в 07:45\. Скажет: / })).toBeVisible();
  core.sayByClock(core.state.repeats[0]!.id);
  await expect(messages(page).last()).toContainText("Прогони тесты");
  await expect(messages(page).last()).toContainText("По расписанию");
});

test("what is written is repeated from the send button, and leaves the field for the schedule", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  await messageBox(page).fill("Закончилась ли обработка?");
  await sendButton(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Отправлять по расписанию" }).click();
  await expect(dialog(page).getByRole("textbox", { name: "Что говорить" })).toHaveValue("Закончилась ли обработка?");
  // There is only one to say it to.
  await expect(dialog(page).getByRole("group", { name: "Кому" })).toHaveCount(0);
  await dialog(page).getByRole("radio", { name: "Через промежуток" }).check();
  await dialog(page).getByRole("radio", { name: "Своё" }).check();
  const begin = dialog(page).getByRole("button", { name: "Сохранить", exact: true });
  await dialog(page).getByLabel("Минут между повторами").fill("3");
  await expect(begin).toBeDisabled();
  await dialog(page).getByLabel("Минут между повторами").fill("45");
  await begin.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(messageBox(page)).toHaveValue("");
  expect(core.state.repeats[0]!.rule).toEqual({ kind: "every", minutes: 45 });
  expect(core.sent("/messages")).toHaveLength(0);
});

test("the settings show everything that is repeated, switch it, and say why something is silent", async ({ page, core }) => {
  repeats(core, "video");
  repeats(core, "old", { text: "Собери список задач", rule: { kind: "at", time: "18:00", days: [5] } });
  await page.goto(`${core.url}/settings/clock`);
  const list = page.getByRole("list", { name: "Расписание" });
  const [video, old] = [list.getByRole("listitem").first(), list.getByRole("listitem").last()];
  await expect(video).toContainText("Каждые 3 часа, Загрузка видео обрывается на 90%");
  await expect(video).toContainText("Скажет: ");
  await expect(old).toContainText("По пятницам в 18:00");
  await expect(old).toContainText("Чат в архиве, оттуда ничего не говорится");
  await expect(old.getByRole("switch")).toBeDisabled();
  await expect(old.getByRole("switch")).not.toBeChecked();

  await video.getByRole("switch", { name: "Повторять: Прогони тесты" }).click();
  await expect(video).toContainText("Выключено");
  expect(core.state.repeats[0]).toMatchObject({ on: false, next: undefined });
  core.failures.push({ request: "PUT /api/repeats", how: "refuse", problem: "Хранилище занято." });
  await video.getByRole("switch").click();
  await expect(page.getByText("Расписание не сохранилось. Хранилище занято.")).toBeVisible();
  await expect(video.getByRole("switch")).not.toBeChecked();

  await video.getByRole("button", { name: "Изменить: Прогони тесты" }).click();
  await dialog(page).getByRole("radio", { name: "Час", exact: true }).check();
  await dialog(page).getByRole("button", { name: "Сохранить" }).click();
  await expect(video).toContainText("Каждый час");
  await video.getByRole("button", { name: "Изменить: Прогони тесты" }).click();
  await dialog(page).getByRole("button", { name: "Больше не повторять" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  expect(core.state.repeats.at(-1)).toMatchObject({ text: "Прогони тесты", rule: { kind: "every", minutes: 60 }, on: false });
});

test("a chat that repeats something leads to it, and an erased chat takes its schedule along", async ({ page, core }) => {
  repeats(core, "safari");
  repeats(core, "thrown", { text: "Напомни про письмо" });
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("button", { name: /^Повторяется: Каждые 3 часа/ }).click();
  await expect(dialog(page).getByRole("textbox", { name: "Что говорить" })).toHaveValue("Прогони тесты");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);

  await page.goto(`${core.url}/settings/clock`);
  const list = page.getByRole("list", { name: "Расписание" });
  await expect(list).toContainText("Чат в корзине, оттуда ничего не говорится");
  const gone = core.chat("thrown");
  core.state.chats = core.state.chats.filter((chat) => chat !== gone);
  core.push({ type: "chat_gone", id: "thrown" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
});

const now = "Запустить сейчас";
const asked = (core: MockCore) => core.sent("/now").map(({ path }) => path);
/** Over the chats on a phone, and in the sidebar of a wide page. */
const list = (page: Page) => page.getByRole("navigation", { name: "Чаты" }).first();
/** The names over the groups, from the top, without what they count. */
const groupsOf = (page: Page) => list(page).locator("section h2").evaluateAll((all) => all.map((one) => one.firstElementChild?.firstChild?.textContent ?? one.textContent));
const inGroup = (page: Page, name: string) => list(page).locator("section").filter({ has: page.getByRole("heading", { name: new RegExp(`^${name}`) }) }).locator("[data-chat]");
const chatsOf = (page: Page, name: string) => inGroup(page, name).evaluateAll((all) => all.map((one) => one.getAttribute("data-chat")));

test("what the clock would say later is said right now, and the clock keeps its time", async ({ page, core }) => {
  const one = repeats(core, "safari");
  repeats(core, "old", { text: "Собери список задач" });
  await page.goto(`${core.url}/settings/clock`);
  // The sidebar has it as well.
  const run = page.getByRole("main").getByRole("button", { name: `${now}: Прогони тесты` });
  const put = page.getByRole("main").getByRole("button", { name: `${now}: Собери список задач` });
  await expect(put, "its chat is in the archive").toBeDisabled();
  // The second half of a double click is no wish to hear it twice.
  await run.dblclick();
  await expect(page.getByRole("main").getByRole("button", { name: "Запущено" })).toBeVisible();
  const notice = page.getByRole("status").filter({ hasText: "Запущено: «Прогони тесты»" });
  await expect(notice).toBeVisible();
  expect(asked(core)).toEqual([`/api/repeats/${one.id}/now`]);
  expect(core.state.repeats[0]).toEqual(one);
  await notice.getByRole("button", { name: "Открыть чат" }).click();
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
  await expect(messages(page).last()).toContainText("Прогони тесты");
  await expect(messages(page).last()).toContainText("По расписанию");

  // In the chat itself nobody has to be told where it has gone.
  core.actor("safari").finish();
  await page.getByRole("button", { name: /^Повторяется: Каждые 3 часа/ }).click();
  await dialog(page).getByRole("textbox", { name: "Что говорить" }).fill("Прогони тесты и линтер");
  await dialog(page).getByRole("button", { name: now }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(messages(page).last(), "what has just been written there").toContainText("Прогони тесты и линтер");
  expect(core.state.repeats[0]!.text).toBe("Прогони тесты и линтер");
  await expect(page.getByText(/^Запущено: /)).toHaveCount(0);
});

test("a run that the Mac refuses or that gets lost says so, and the next press is the same try", async ({ page, core }) => {
  repeats(core, "safari");
  await page.goto(`${core.url}/settings/clock`);
  // The sidebar has it as well.
  const run = page.getByRole("main").getByRole("button", { name: `${now}: Прогони тесты` });
  core.failures.push({ request: "/now", how: "refuse", problem: "Прошлый раз ещё не закончен." });
  await run.click();
  await expect(page.getByText("Не запустилось. Прошлый раз ещё не закончен.")).toBeVisible();
  core.failures.push({ request: "/now", how: "lose", times: 5 });
  await run.click();
  await expect(page.getByText(/^Не запустилось\. (?!Прошлый)/)).toBeVisible({ timeout: 30_000 });
  core.failures.length = 0;
  await run.click();
  await expect(page.getByText("Запущено: «Прогони тесты»")).toBeVisible();
  const said = core.events.filter(({ chatId, body }) => chatId === "safari" && body.kind === "user" && body.repeated);
  expect(said, "the answer was lost, and not the words").toHaveLength(1);
});

test("the menu of a chat runs what is repeated there, and of several each by its name", async ({ page, core, viewport }) => {
  const wide = isWide(viewport?.width);
  repeats(core, "safari");
  await page.goto(wide ? `${core.url}/chat/video` : `${core.url}/chats`);
  const menu = () => row(page, "safari").getByRole("button", { name: /^Действия: Подложка вкладки/ }).click();
  await menu();
  await page.getByRole("menuitem", { name: now, exact: true }).click();
  await expect.poll(() => asked(core)).toHaveLength(1);
  core.state.repeats.push({ ...core.state.repeats[0]!, id: "second", text: "Собери всё, что изменилось со вчера, и напиши коротко по каждому файлу", on: false });
  core.push({ type: "repeats", repeats: core.state.repeats });
  await menu();
  await expect(page.getByRole("menuitem", { name: /^Запустить сейчас/ })).toHaveText([
    "Запустить сейчас: Прогони тесты",
    "Запустить сейчас: Собери всё, что изменилось со вчера, и н…",
  ]);
  await page.getByRole("menuitem", { name: /^Запустить сейчас: Собери/ }).click();
  await expect.poll(() => asked(core).at(-1)).toBe("/api/repeats/second/now");

  // And from the search, wherever one is.
  core.state.repeats.push({ ...core.state.repeats[0]!, id: "third", text: "Проверь ссылки" });
  core.push({ type: "repeats", repeats: core.state.repeats });
  if (wide) await page.keyboard.press("ControlOrMeta+k");
  else await page.getByRole("button", { name: "Найти", exact: true }).click();
  const search = page.getByRole("dialog", { name: "Поиск" });
  await search.getByRole("combobox").fill("запустить ссылки");
  await search.getByRole("option", { name: "Запустить сейчас: Проверь ссылки" }).click();
  await expect.poll(() => asked(core).at(-1)).toBe("/api/repeats/third/now");
});

test("chats with a schedule stand in a group of their own, the next one first, until the person wants them back", async ({ page, core, viewport }) => {
  const wide = isWide(viewport?.width);
  const home = wide ? `${core.url}/chat/video` : `${core.url}/chats`;
  repeats(core, "safari", { next: new Date(Date.now() + 5 * 60 * 60_000).toISOString() });
  repeats(core, "video", { next: new Date(Date.now() + 60 * 60_000).toISOString() });
  await page.goto(home);
  await expect.poll(async () => (await groupsOf(page)).slice(0, 2)).toEqual(["Нужен я", "По расписанию"]);
  await expect.poll(() => chatsOf(page, "По расписанию")).toEqual(["video", "safari"]);
  await expect(list(page).locator("[data-chat=safari]"), "and nowhere else").toHaveCount(1);
  const time = inGroup(page, "По расписанию").first().locator("time");
  await expect(time).toHaveAttribute("datetime", core.state.repeats[1]!.next!);
  await expect(time).toContainText(/Скажет: /);
  if (wide) {
    // The button comes with the mouse.
    await inGroup(page, "По расписанию").last().hover();
    await inGroup(page, "По расписанию").last().getByRole("button", { name: `${now}: Прогони тесты` }).click();
    await expect.poll(() => asked(core)).toEqual(["/api/repeats/repeat-safari/now"]);
  }

  await page.getByRole("button", { name: "Чаты по расписанию" }).first().click();
  await expect.poll(() => chatsOf(page, "По расписанию")).toEqual(wide ? ["video"] : []);
  expect(core.state.settings).toEqual({ folded: [":clock"] });
  await list(page).getByRole("link", { name: /^По расписанию/ }).click();
  await expect(page).toHaveURL(`${core.url}/settings/clock`);
  await page.getByRole("switch", { name: /^Отдельной группой в списке чатов/ }).click();
  await expect.poll(() => core.state.settings.clockApart).toBe(false);
  await page.goto(home);
  await expect(list(page).locator("[data-chat=safari]")).toContainText("Повторяется");
  await expect(page.getByRole("button", { name: "Чаты по расписанию" })).toHaveCount(0);

  // Then the filter still finds them.
  await page.goto(`${core.url}/chats`);
  await filter(page, "По расписанию");
  await expect(page).toHaveURL(/state=clock/);
  await expect(page.getByRole("main").locator("[data-chat]")).toHaveCount(2);
});

test("a pinned chat stands over the projects and stays there, on every device", async ({ page, core, viewport }) => {
  await page.goto(isWide(viewport?.width) ? `${core.url}/chat/video` : `${core.url}/chats`);
  const menu = (item: string) => async () => {
    await list(page).locator("[data-chat=safari]").getByRole("button", { name: /^Действия: / }).click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  await menu("Закрепить")();
  // At once, although the pointer is over the list.
  await expect.poll(() => chatsOf(page, "Закреплённые")).toEqual(["safari"]);
  await expect(list(page).locator("[data-chat=safari]")).toHaveCount(1);
  expect(core.state.settings).toEqual({ pinnedChats: ["safari"] });
  // What the clock says there does not move it.
  repeats(core, "safari");
  core.push({ type: "repeats", repeats: core.state.repeats });
  await expect(list(page).locator("[data-chat=safari]")).toContainText("Повторяется");
  await page.reload();
  await expect.poll(() => chatsOf(page, "Закреплённые")).toEqual(["safari"]);
  await menu("Открепить")();
  await expect.poll(() => chatsOf(page, "По расписанию")).toEqual(["safari"]);
  await expect.poll(() => core.state.settings).toEqual({});
});
