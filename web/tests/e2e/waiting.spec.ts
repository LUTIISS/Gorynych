import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, commandKey, lanes, leftBelow, messageBox, messages, send, sendButton } from "./steps.ts";
import { arrived, card, editor, remove, row, rows, rowMenu, sayNow, wait, words } from "./waiting-steps.ts";

/** Claude is at work in this chat, and is alone in it. */
const CHAT = "video";
const open = (page: Page, core: MockCore, id = CHAT) => page.goto(`${core.url}/chat/${id}`);

test("what is sent while somebody works stands over the field, and comes into the chat when its turn comes", async ({ page, core }) => {
  await open(page, core);
  const claude = core.actor(CHAT);
  await expect(messages(page)).toHaveCount(1);
  await send(page, "Первое");
  await expect(card(page)).toContainText("Уйдёт, когда Claude закончит");
  await send(page, "Второе");
  await expect(card(page)).toContainText("Уйдут по очереди, когда Claude закончит");
  await expect.poll(() => words(page)).toEqual(["Первое", "Второе"]);
  await expect(messageBox(page)).toHaveValue("");
  await expect(messages(page)).toHaveCount(1);

  claude.finish();
  await expect(messages(page).last()).toContainText("Первое");
  await expect.poll(() => words(page)).toEqual(["Второе"]);
  claude.say("Ответ на первое.");
  await expect(lanes(page, "Claude").last()).toContainText("Ответ на первое.");
  claude.finish();
  await expect(messages(page).last()).toContainText("Второе");
  await expect(card(page)).toHaveCount(0);
});

test("nothing jumps: the message stands in its place before the Mac has answered, and the field stays where it is", async ({ page, core }) => {
  await open(page, core);
  await expect(messages(page).last()).toBeVisible();
  await expect.poll(() => leftBelow(page)).toBe(0);
  const field = await boxOf(messageBox(page));
  const arrive = core.hold("/messages");
  await send(page, "Первое");
  await expect(rows(page)).toHaveCount(1);
  expect(await boxOf(messageBox(page))).toEqual(field);
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const now = [...document.querySelectorAll("[data-words]")].map((one) => one.textContent).join();
      if (seen.at(-1) !== now) seen.push(now);
      requestAnimationFrame(look);
    };
    look();
  });
  arrive();
  await expect.poll(() => core.chat(CHAT).line?.length).toBe(1);
  await send(page, "Второе");
  await arrived(page, "Второе");
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen, "each of them once, and never away").toEqual(["Первое", "Первое,Второе"]);
  expect(await boxOf(messageBox(page))).toEqual(field);
  await expect.poll(() => leftBelow(page), "the end of the chat stays in sight").toBe(0);
});

test("a message is changed where it stands, and the line waits for that", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое", "Второе");
  await row(page, "Первое").click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue("Первое");
  await expect(card(page)).toContainText("Очередь ждёт, пока ты правишь");
  await expect.poll(() => core.chat(CHAT).line![0]!.editing).toBe(true);
  core.actor(CHAT).finish();
  await editor(page).fill("Первое, но лучше");
  expect(core.chat(CHAT).line).toHaveLength(2);
  await card(page).getByRole("button", { name: "Сохранить" }).click();
  await expect(messages(page).last()).toContainText("Первое, но лучше");
  await expect.poll(() => words(page)).toEqual(["Второе"]);
});

test("Escape leaves it as it was, and nobody waits any longer", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "there is a button for a finger");
  await open(page, core);
  await wait(page, "Первое");
  await row(page, "Первое").click();
  await editor(page).fill("Совсем другое");
  await page.keyboard.press("Escape");
  await expect.poll(() => words(page)).toEqual(["Первое"]);
  await expect(messageBox(page)).toBeFocused();
  await expect.poll(() => core.chat(CHAT).line![0]!.editing).toBe(undefined);
});

test("whoever goes on to another message in the line has kept the first change", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое", "Второе");
  await row(page, "Первое").click();
  await editor(page).fill("Первое, но лучше");
  await row(page, "Второе").click();
  await expect(editor(page)).toHaveValue("Второе");
  await expect(row(page, "Первое, но лучше")).toBeVisible();
  await expect.poll(() => core.chat(CHAT).line!.map(({ text }) => text)).toEqual(["Первое, но лучше", "Второе"]);
});

test("a change that was begun is still open after a reload", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое");
  await row(page, "Первое").click();
  await editor(page).fill("Первое, и ещё кое-что");
  await page.reload();
  await expect(editor(page)).toHaveValue("Первое, и ещё кое-что");
  await editor(page).press("Escape");
  await expect.poll(() => words(page)).toEqual(["Первое"]);
});

test("words that were written for a message that is gone meanwhile are not lost", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое");
  await row(page, "Первое").click();
  await editor(page).fill("Первое и подробности");
  // From another device.
  const { id } = core.chat(CHAT).line![0]!;
  await page.request.delete(`${core.url}/api/line/${id}`, { data: {}, headers: { "x-gorynych": "1" } });
  await expect(messageBox(page)).toHaveValue("Первое и подробности");
  await expect(page.getByText("Этого сообщения в очереди уже нет. Правка лежит в поле ввода.")).toBeVisible();
});

test("one that was taken away can be brought back to its place", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое", "Второе", "Третье");
  await remove(page, "Второе");
  await expect.poll(() => words(page)).toEqual(["Первое", "Третье"]);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect.poll(() => words(page)).toEqual(["Первое", "Второе", "Третье"]);
});

test("the order changes in the menu, with the keys and with the grip", async ({ page, core, isMobile }) => {
  await open(page, core);
  await wait(page, "Первое", "Второе", "Третье");
  await rowMenu(page, "Третье", "Выше");
  await expect.poll(() => words(page)).toEqual(["Первое", "Третье", "Второе"]);
  await expect.poll(() => core.chat(CHAT).line!.map(({ text }) => text)).toEqual(["Первое", "Третье", "Второе"]);
  if (isMobile) return;

  await messageBox(page).click();
  await page.keyboard.press("ArrowUp");
  await expect(row(page, "Второе")).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(() => words(page)).toEqual(["Первое", "Второе", "Третье"]);
  await expect(row(page, "Второе")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "Третье")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(messageBox(page)).toBeFocused();

  const grip = rows(page).nth(2).locator("[data-grip]");
  await rows(page).nth(2).hover();
  const from = await boxOf(grip);
  const to = await boxOf(rows(page).nth(0));
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 4, to.y + 4, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => words(page)).toEqual(["Третье", "Первое", "Второе"]);
  await expect.poll(() => core.chat(CHAT).line!.map(({ text }) => text)).toEqual(["Третье", "Первое", "Второе"]);
});

test("the keyboard removes one and goes on to the next, and a letter goes into the field", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "there is no such keyboard");
  await open(page, core);
  await wait(page, "Первое", "Второе");
  await messageBox(page).click();
  await page.keyboard.press("ArrowUp");
  await expect(row(page, "Второе")).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(row(page, "Первое")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(" и ещё");
  await page.keyboard.press("Enter");
  await expect.poll(() => words(page)).toEqual(["Первое и ещё"]);
  await page.keyboard.press("ArrowUp");
  await expect(row(page, "Первое и ещё")).toBeFocused();
  await page.keyboard.type("no");
  await expect(messageBox(page)).toHaveValue("no");
  await expect(messageBox(page)).toBeFocused();
});

test("the work is stopped for one of them, and the others keep their order", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое", "Второе", "Срочное");
  await rowMenu(page, "Срочное", "Остановить и начать с этого");
  await expect(messages(page).last()).toContainText("Срочное");
  await expect(lanes(page, "Claude").nth(-2)).toContainText("Остановлено");
  await expect.poll(() => words(page)).toEqual(["Первое", "Второе"]);
});

test("said now it goes into the running work, nobody is stopped, and it stands where it was read", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое", "Второе");
  const claude = core.actor(CHAT);
  claude.say("Начал.");
  await sayNow(page, "Второе").click();
  await expect.poll(() => words(page)).toEqual(["Второе", "Первое"]);
  await expect(rows(page).first()).toContainText("Прочтёт, как закончит этот шаг");
  // What the agent has already is not the person's any more.
  await expect(rows(page).first().getByRole("button", { name: /^(Изменить|Убрать|Сейчас)/ })).toHaveCount(0);
  claude.reads();
  claude.say("Учёл второе.");
  await expect(messages(page).last()).toContainText("Второе");
  await expect(lanes(page, "Claude").last()).toContainText("Учёл второе.");
  await expect(lanes(page, "Claude").nth(-2)).toContainText("Начал.");
  await expect(lanes(page, "Claude").nth(-2)).not.toContainText("Остановлено");
  await expect.poll(() => words(page)).toEqual(["Первое"]);
  claude.finish();
  await expect(messages(page).last()).toContainText("Первое");
});

test("an answer that had not begun is answered with the next message, and says so", async ({ page, core }) => {
  await open(page, core, "safari");
  await page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name: "Codex", exact: true }).click();
  await send(page, "Первое");
  await expect(lanes(page, "Claude").last()).toContainText("Думает");
  await wait(page, "Второе");
  await sayNow(page, "Второе").click();
  core.actor("safari").reads();
  await expect(lanes(page, "Claude").nth(-2)).toContainText("Ответ ниже, сразу на оба сообщения");
  await expect(lanes(page, "Claude").last()).toContainText("Думает");
});

test("a program that takes nothing in the middle leaves it first in the line, and the other way is there", async ({ page, core }) => {
  core.line.isDeaf = true;
  await open(page, core);
  await wait(page, "Первое", "Второе");
  await sayNow(page, "Второе").click();
  await expect(rows(page).first()).toContainText("Посреди ответа не берёт, уйдёт первым");
  await expect.poll(() => words(page)).toEqual(["Второе", "Первое"]);
  await rowMenu(page, "Второе", "Остановить и начать с этого");
  await expect(messages(page).last()).toContainText("Второе");
});

test("Command with Enter says it at once, Enter puts it into the line, and the two can be changed round", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "there is no such keyboard");
  await open(page, core);
  const command = await commandKey(page);
  await messageBox(page).fill("В очередь");
  await page.keyboard.press("Enter");
  await arrived(page, "В очередь");
  await messageBox(page).fill("Сразу");
  await page.keyboard.press(`${command}+Enter`);
  await expect(rows(page).first()).toContainText("Прочтёт, как закончит этот шаг");
  await expect.poll(() => words(page)).toEqual(["Сразу", "В очередь"]);
  core.actor(CHAT).reads();
  await expect(messages(page).last()).toContainText("Сразу");

  await page.goto(`${core.url}/settings/keys`);
  const ways = page.getByRole("list", { name: "Пока кто-то отвечает" }).getByRole("listitem");
  await expect(ways.first()).toHaveText(/^Поставить сообщение в очередьEnter$/);
  // It is changed where everything about messages is, and seen here.
  await page.getByRole("link", { name: "Поменять их местами" }).click();
  await expect(page).toHaveURL(`${core.url}/settings/chats#enter`);
  await page.getByRole("switch", { name: /^Enter говорит сразу/ }).click();
  await expect.poll(() => core.state.settings.enter).toBe("now");
  await page.goBack();
  await expect(ways.first()).toHaveText(/^Поставить сообщение в очередь(⌘|Ctrl\+)Enter$/);
  await open(page, core);
  await messageBox(page).fill("Теперь сразу");
  await page.keyboard.press("Enter");
  await expect(rows(page).first()).toContainText("Прочтёт, как закончит этот шаг");
});

test("a finger that holds the button finds the other way to send", async ({ page, core }) => {
  await open(page, core);
  await messageBox(page).fill("Сразу");
  await sendButton(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Сказать сейчас, не прерывая" }).click();
  await expect(card(page)).toContainText("Claude прочтёт, как закончит этот шаг");
  await expect(messageBox(page)).toHaveValue("");
});

test("after a mistake nothing goes by itself, and one press takes up the answer and then the line", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое", "Второе");
  const claude = core.actor(CHAT);
  claude.say("Начал.");
  claude.finish("failed", "Связь прервалась");
  await expect(card(page)).toContainText("Claude не закончил ответ, очередь ждёт");
  await expect.poll(() => words(page)).toEqual(["Первое", "Второе"]);
  await card(page).getByRole("button", { name: "Продолжить" }).click();
  await expect(card(page)).toContainText("Уйдут по очереди, когда Claude закончит");
  claude.say("Закончил.");
  await expect(lanes(page, "Claude").last()).toContainText("Закончил.");
  claude.finish();
  await expect(messages(page).last()).toContainText("Первое");
});

test("what is typed after a stop goes at once, and one of the line can go before the others", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое", "Второе");
  const claude = core.actor(CHAT);
  claude.finish("stopped");
  await expect(card(page)).toContainText("Claude остановлен, очередь ждёт");
  await sayNow(page, "Второе").click();
  await expect(messages(page).last()).toContainText("Второе");
  await expect.poll(() => words(page)).toEqual(["Первое"]);
  claude.finish("stopped");
  await send(page, "Стоп, не то");
  await expect(messages(page).last()).toContainText("Стоп, не то");
  await expect.poll(() => words(page)).toEqual(["Первое"]);
});

test("when the limit has run out it is said when it comes back, and the line can wait for that", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое");
  core.actor(CHAT).finish("failed", "Лимит закончился");
  core.line.setBack(CHAT, new Date(Date.now() + 2.5 * 3_600_000).toISOString());
  await expect(card(page)).toContainText(/Лимит Claude вернётся через 2 ч (29|30) мин, очередь ждёт/);
  await card(page).getByRole("button", { name: /^Продолжить в \d\d:\d\d$/ }).click();
  await expect(card(page)).toContainText(/Очередь пойдёт сама через 2 ч (29|30) мин/);
  await card(page).getByRole("button", { name: "Отменить" }).click();
  await expect(card(page)).toContainText("очередь ждёт");
});

test("while somebody asks, the line waits for the answer and says so", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое");
  core.actor(CHAT).ask({ tool: "Команда", title: "Запустить команду", detail: "pnpm test" });
  await expect(card(page)).toContainText("Claude ждёт твоего ответа, потом пойдёт очередь");
});

test("all of them can go as one message, and that is remembered", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое", "Второе");
  const together = card(page).getByRole("button", { name: "Вместе" });
  await expect(together).toHaveAttribute("aria-pressed", "false");
  await together.click();
  await expect(together).toHaveAttribute("aria-pressed", "true");
  await expect(card(page)).toContainText("Уйдут вместе, когда Claude закончит");
  await expect.poll(() => core.state.settings.line).toBe("together");
  core.actor(CHAT).finish();
  await expect(messages(page).last()).toContainText("Первое Второе");
  await expect(card(page)).toHaveCount(0);
  await wait(page, "Третье", "Четвёртое");
  await expect(card(page)).toContainText("Уйдут вместе");
});

test("nobody who is free waits for somebody who is busy, and it is seen whom a message is for", async ({ page, core }) => {
  await open(page, core, "safari");
  await send(page, "Проверьте оба");
  await expect(lanes(page, "Claude").last()).toContainText("Думает");
  core.actor("safari", 1).finish();
  // Only one of them still works, so the other begins, and the message leaves for the chat.
  await send(page, "И ещё одно");
  await expect(messages(page).last()).toContainText("И ещё одно");
  await expect(lanes(page, "Claude").last()).toContainText("Ответит, когда закончит прошлое");
  // Only for the one that is busy.
  await page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name: "Codex", exact: true }).click();
  await send(page, "Только тебе");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Claude");
});

test("the same line is seen on every device, and nobody goes past a message that is being changed elsewhere", async ({ page, core }) => {
  await open(page, core);
  await wait(page, "Первое");
  const [member] = core.chat(CHAT).members;
  core.sayTo(CHAT, "С телефона", [member!.id]);
  await expect.poll(() => words(page)).toEqual(["Первое", "С телефона"]);
  const { id } = core.chat(CHAT).line![0]!;
  await page.request.patch(`${core.url}/api/line/${id}`, { data: { editing: true }, headers: { "x-gorynych": "1" } });
  await expect(rows(page).first()).toContainText("Правят на другом устройстве");
  core.actor(CHAT).finish();
  await expect(card(page)).toContainText("Очередь ждёт конца правки");
});

test("without a connection it stands in the line all the same and says that it has not left", async ({ page, core }) => {
  await open(page, core);
  core.failures.push({ request: "/messages", how: "refuse", problem: "Mac не отвечает" });
  await send(page, "Первое");
  await expect(card(page)).toContainText("Осталось на этом устройстве");
  await expect(card(page)).toContainText("Не отправлено. Mac не отвечает");
  await expect(messageBox(page)).toHaveValue("");
  await card(page).getByRole("button", { name: "Отправить ещё раз" }).click();
  await arrived(page, "Первое");
  await expect(card(page)).not.toContainText("Не отправлено");
  expect(core.chat(CHAT).line).toHaveLength(1);
});

test("what has not arrived stays where it stood, whoever begins or ends meanwhile", async ({ page, core }) => {
  await open(page, core, "safari");
  const lose = () => core.failures.push({ request: "/messages", how: "refuse", problem: "Mac не отвечает" });
  const said = (words: string) => messages(page).filter({ hasText: words });
  // Everybody was free, so it was for the chat.
  lose();
  await send(page, "Первое");
  await expect(said("Первое")).toContainText("Не доставлено. Mac не отвечает");
  await send(page, "Второе");
  await expect(lanes(page, "Claude").last()).toContainText("Думает");
  await expect(said("Первое")).toBeVisible();
  await expect(card(page)).toHaveCount(0);

  // They are at work now, so this one was for the line.
  lose();
  await send(page, "Третье");
  await expect(card(page)).toContainText("Не отправлено. Mac не отвечает");
  for (const place of [0, 1]) core.actor("safari", place).finish();
  await expect(page.getByRole("button", { name: /^Остановить/ })).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  await expect(said("Первое")).toBeVisible();
  await card(page).getByRole("button", { name: "Отправить ещё раз" }).click();
  await expect(said("Третье")).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("one that is meant for the line waits there for its files, and a file that is lost can be sent again", async ({ page, core }) => {
  await open(page, core);
  const release = core.hold("POST /api/files");
  await page.locator("input[type=file]").first().setInputFiles({ name: "сетка.txt", mimeType: "text/plain", buffer: Buffer.from("12 колонок") });
  await send(page, "Вот сетка");
  await expect(card(page)).toContainText("Ждёт файлы");
  core.failures.push({ request: "POST /api/files", how: "refuse", problem: "Файл не сохранился" });
  release();
  await expect(card(page)).toContainText("Не отправлено. Файл не сохранился");
  await card(page).getByRole("button", { name: "Отправить ещё раз" }).click();
  await arrived(page, "Вот сетка");
  await expect(rows(page)).toContainText("1 файл");
  await expect(messages(page)).toHaveCount(1);
});

test("a message whose answer was lost on the way is not told as undelivered", async ({ page, core }) => {
  await open(page, core);
  core.failures.push({ request: "/messages", how: "lose" });
  await send(page, "Первое");
  await arrived(page, "Первое");
  await expect(card(page)).not.toContainText("Не отправлено");
  await expect(rows(page)).toHaveCount(1);
});

test("a phone finds everything in the menu of a row, and a file goes along", async ({ page, core, viewport }) => {
  test.skip(isWide(viewport?.width), "a wide page has buttons for the most of it");
  await open(page, core);
  await page.locator("input[type=file]").first().setInputFiles({ name: "сетка.txt", mimeType: "text/plain", buffer: Buffer.from("12 колонок") });
  await messageBox(page).fill("Вот сетка");
  await expect(sendButton(page)).toBeEnabled();
  await sendButton(page).click();
  await expect(rows(page).first()).toContainText("1 файл");
  await rows(page).first().getByRole("button", { name: /^Действия/ }).click();
  for (const name of ["Сказать сейчас, не прерывая", "Остановить и начать с этого", "Изменить", "Убрать"]) {
    await expect(page.getByRole("menuitem", { name })).toBeVisible();
  }
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("the queue says the same", async ({ page, core }) => {
    await open(page, core);
    await send(page, "First");
    await expect(card(page)).toContainText("Will be sent when Claude is done");
    await send(page, "Second");
    await expect(card(page)).toContainText("Will be sent one by one when Claude is done");
    core.actor(CHAT).finish("failed", word("Связь прервалась", "The connection was lost"));
    await expect(card(page)).toContainText("Claude did not finish the answer, the queue is waiting");
    await card(page).getByRole("button", { name: "Continue" }).click();
    core.actor(CHAT).finish();
    await expect(messages(page).last()).toContainText("First");
  });
});
