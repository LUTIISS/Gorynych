import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { act, arrows, catchCopies, change, changeField, openActs, openAnswerActs } from "./message-steps.ts";
import { expect, test } from "./setup.ts";
import { boxOf, lanes, messageBox, messages, send, sendButton } from "./steps.ts";
import { card } from "./waiting-steps.ts";

test("an answer is copied with one press: as it was written, and formatted for a document", async ({ page, core }) => {
  const copied = await catchCopies(page);
  await page.goto(`${core.url}/chat/safari`);
  const lane = lanes(page, "Codex").last();
  // The last answers show it without being pointed at.
  const copy = lane.getByRole("button", { name: "Скопировать ответ: Codex" });
  await expect(copy).toBeInViewport();
  await copy.click();
  const { "text/plain": words, "text/html": html } = await copied();
  expect(words).toMatch(/^Не теряется\. В тёмной теме подложка `#2a2725`[^]*`shots\/tabs`\.$/);
  expect(html).toContain("<code>#2a2725</code>");
  await expect(lane.getByRole("button", { name: "Скопировано" })).toBeVisible();
  await expect(lane.getByRole("status")).toHaveText("Скопировано");
  await expect(copy).toBeVisible();

  await openAnswerActs(page, "Codex", lane);
  await act(page, "Скопировать без разметки").click();
  await expect(page.getByText("Скопировано")).toBeVisible();
  expect(await copied()).toEqual({ "text/plain": words!.replaceAll("`", "") });
});

test("what an agent says on its way can be left out", async ({ page, core }) => {
  const copied = await catchCopies(page);
  await page.goto(`${core.url}/chat/safari`);
  await send(page, "Почини");
  const [claude, codex] = [core.actor("safari", 0), core.actor("safari", 1)];
  claude.say("Смотрю, где это.");
  claude.tool("Правка", "src/a.ts");
  claude.say("**Готово.**");
  codex.say("Согласен.");
  const lane = lanes(page, "Claude").last();
  await expect(lane).toContainText("Готово.");
  // Nothing is offered while it is still at work.
  await expect(lane.getByRole("button", { name: /^Скопировать/ })).toHaveCount(0);
  claude.finish();
  codex.finish();
  await lane.getByRole("button", { name: "Скопировать ответ: Claude" }).click();
  expect((await copied())["text/plain"]).toBe("Смотрю, где это.\n\n**Готово.**");
  await openAnswerActs(page, "Claude");
  await act(page, "Скопировать только итог").click();
  await expect.poll(async () => (await copied())["text/plain"]).toBe("**Готово.**");
  // The other one has said only one thing.
  await openAnswerActs(page, "Codex");
  await expect(act(page, "Скопировать только итог")).toHaveCount(0);
});

test("a question goes along with all of its answers, each under the name of who has given it", async ({ page, core }) => {
  const copied = await catchCopies(page);
  await page.goto(`${core.url}/chat/safari`);
  await openActs(page, messages(page).first());
  await act(page, "Скопировать вопрос и все ответы").click();
  await expect(page.getByText("Скопировано")).toBeVisible();
  const { "text/plain": words, "text/html": html } = await copied();
  expect(words).toMatch(/^> Посмотри на снимок[^]*\n\n\*\*Claude\*\*\n\nПодложка тянется[^]*\n\n\*\*Codex\*\*\n\nНашёл то же место/);
  expect(html).toMatch(/^<blockquote><p>Посмотри на снимок/);
  // Only one was asked here.
  await openActs(page);
  await act(page, "Скопировать вопрос и ответ").click();
  await expect.poll(async () => (await copied())["text/plain"]).toMatch(/^> Берём вариант Claude\.[^]*\*\*Codex\*\*/);
});

test("one's own message is copied from its corner", async ({ page, core, isMobile }) => {
  const copied = await catchCopies(page);
  await page.goto(`${core.url}/chat/video`);
  const message = messages(page).last();
  if (isMobile) {
    await openActs(page);
    // Nobody has finished an answer here yet, and what there is of it goes along.
    await act(page, "Скопировать сообщение").click();
  } else {
    await message.hover();
    await message.getByRole("button", { name: "Скопировать сообщение" }).click();
  }
  expect(await copied()).toEqual({ "text/plain": "Загрузка видео больше 200 МБ обрывается на 90%. Найди причину." });
});

test("a long message of one's own is seen by its beginning and its end, and unfolds in its place", async ({ page, core }) => {
  const copied = await catchCopies(page);
  const log = Array.from({ length: 140 }, (_, at) => `строка ${at + 1}, всё идёт`);
  const words = [...log, "", "Что здесь не так?"].join("\n");
  await page.goto(`${core.url}/chat/video`);
  core.actor("video").finish();
  await send(page, words);
  const own = messages(page).last();
  const more = own.getByRole("button", { name: "Показать целиком, 142 строки" });
  const less = own.getByRole("button", { name: "Свернуть" });
  await expect(own).toContainText("строка 1, всё идёт");
  await expect(own).toContainText("Что здесь не так?");
  await expect(own).not.toContainText("строка 70,");
  await expect(more).toBeInViewport();
  core.actor("video").say(Array.from({ length: 40 }, (_, at) => `Ответ, абзац ${at + 1}.`).join("\n\n"));
  core.actor("video").finish();
  // All of it is copied, whatever is seen.
  await openActs(page);
  await act(page, "Скопировать сообщение").click();
  expect(await copied()).toEqual({ "text/plain": words });

  await more.scrollIntoViewIfNeeded();
  const top = (await boxOf(own)).y;
  await more.click();
  await expect(own).toContainText("строка 70, всё идёт");
  expect((await boxOf(own)).y).toBeCloseTo(top, 0);
  // Folded from its end, the button stays under the hand.
  await less.scrollIntoViewIfNeeded();
  const at = (await boxOf(less)).y;
  await less.click();
  await expect(own).not.toContainText("строка 70,");
  await expect.poll(async () => Math.abs((await boxOf(more)).y - at)).toBeLessThanOrEqual(2);

  // Whoever has found something in it sees where that stands.
  const { seq } = core.events.findLast(({ chatId, body }) => chatId === "video" && body.kind === "user")!;
  await page.goto(`${core.url}/chat/video?at=${seq}`);
  await expect(messages(page).last()).toContainText("строка 70, всё идёт");
});

test("the words of a message go round its time, so that nobody reads a narrow column on a phone", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  core.actor("video").finish();
  const words = "Подложка под вкладками тянется на всю страницу, когда я прокручиваю её на iPad. ";
  // One that is shown as it is, and one that is folded.
  for (const times of [5, 30]) {
    await send(page, words.repeat(times).trim());
    const own = messages(page).last();
    await expect(own.locator("time")).toBeVisible();
    const seen = await own.evaluate((article) => {
      const range = document.createRange();
      range.selectNodeContents(article.querySelector("p")!);
      const lines = [...range.getClientRects()].filter(({ width }) => width > 0);
      const time = article.querySelector("time")!.getBoundingClientRect();
      const isBeside = ({ top, bottom }: DOMRect) => top < time.bottom && bottom > time.top;
      return {
        goesUnder: lines.some((line) => !isBeside(line) && line.right > time.left),
        runsInto: lines.some((line) => isBeside(line) && line.right > time.left),
      };
    });
    expect(seen).toEqual({ goesUnder: true, runsInto: false });
    core.actor("video").finish();
  }
});

test("what can be done comes with the mouse or the keyboard, and nothing moves for it", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  const [message, lane] = [messages(page).first(), lanes(page, "Claude").first()];
  const [ofMessage, ofLane] = [message.getByRole("button", { name: "Действия с сообщением" }), lane.getByRole("button", { name: "Действия с ответом: Claude" })];
  const seen = (button: typeof ofLane) => button.evaluate((one) => getComputedStyle(one.parentElement!).opacity);
  if (isMobile) {
    // A finger has nothing to point with.
    expect([await seen(ofMessage), await seen(ofLane)]).toEqual(["1", "1"]);
    await expect(message.locator("time")).toHaveCSS("opacity", "1");
    return;
  }
  await messageBox(page).hover();
  expect([await seen(ofMessage), await seen(ofLane)]).toEqual(["0", "0"]);
  // Pointing scrolls there, so it is not the place on the screen that counts.
  const shape = async () => {
    const [first, second] = [await boxOf(message), await boxOf(lane)];
    return [first.width, first.height, second.width, second.height, second.x - first.x, second.y - first.y].map(Math.round);
  };
  const before = await shape();
  await message.hover();
  await expect.poll(() => seen(ofMessage)).toBe("1");
  expect(await seen(ofLane)).toBe("0");
  await lane.hover();
  await expect.poll(async () => [await seen(ofMessage), await seen(ofLane)]).toEqual(["0", "1"]);
  await messageBox(page).hover();
  await expect.poll(() => seen(ofLane)).toBe("0");
  // The keyboard gets there too, and then it can be seen where one is.
  await message.getByRole("button", { name: "Скопировать сообщение" }).focus();
  await page.keyboard.press("Tab");
  await expect(message.getByRole("button", { name: "Изменить сообщение" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(ofMessage).toBeFocused();
  await expect.poll(() => seen(ofMessage)).toBe("1");
  expect(await shape()).toEqual(before);
});

test.describe("a message that was sent long ago", () => {
  const last = (page: Page) => messages(page).last();
  /** Over the field, for everybody who sees or hears it. */
  const strip = (page: Page) => page.getByRole("status").filter({ hasText: "Другой вариант разговора." });

  test("is changed where it stands, and the old way stays one press away", async ({ page, core, isMobile }) => {
    await page.goto(`${core.url}/chat/safari`);
    const [, second] = core.events.filter(({ chatId, body }) => chatId === "safari" && body.kind === "user");
    await change(page);
    await expect(changeField(page)).toHaveValue(/^Берём вариант Claude\. Codex, проверь/);
    if (!isMobile) await expect(changeField(page)).toBeFocused();
    await expect(page.getByRole("form", { name: "Изменение сообщения" })).toContainText("Файлы такие же, как были до этого сообщения.");
    await changeField(page).fill("Берём вариант Codex");
    await page.getByRole("form", { name: "Изменение сообщения" }).getByRole("button", { name: "Отправить" }).click();

    await expect(last(page)).toContainText("Берём вариант Codex");
    await expect(messages(page)).toHaveCount(2);
    await expect(page.getByText("Не теряется. В тёмной теме")).toHaveCount(0);
    const codex = core.actor("safari", 1);
    expect(core.sent("/messages")[0]!.body).toMatchObject({ instead: second!.seq, text: "Берём вариант Codex", to: [codex.id] });
    codex.say("Хорошо, беру свой.");
    codex.finish();
    await expect(lanes(page, "Codex").last()).toContainText("Хорошо, беру свой.");

    // Looking at the old one asks nobody and changes nothing.
    await expect(arrows(page, "Варианты сообщения")).toContainText("2 из 2");
    // That the person is here and how far they have read is told now and then, and is no change.
    const changes = () => core.requests.filter(({ method, path }) => method !== "GET" && !/\/(look|papers|here|page)$/.test(path)).length;
    const asked = changes();
    await arrows(page, "Варианты сообщения").getByRole("button", { name: "Предыдущий вариант" }).click();
    await expect(last(page)).toContainText("Берём вариант Claude. Codex, проверь");
    await expect(lanes(page, "Codex").last()).toContainText("Не теряется. В тёмной теме");
    await expect(arrows(page, "Варианты сообщения")).toContainText("1 из 2");
    await expect(strip(page)).toHaveText("Другой вариант разговора. Напиши, и он продолжится.");
    await page.getByRole("button", { name: "К текущему" }).click();
    await expect(last(page)).toContainText("Берём вариант Codex");
    await expect(strip(page)).toHaveCount(0);
    expect(changes()).toBe(asked);
  });

  test("goes on in its old version as soon as something is written there", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    await change(page);
    await changeField(page).fill("Иначе");
    await page.getByRole("button", { name: "Отправить", exact: true }).first().click();
    const codex = core.actor("safari", 1);
    await expect(lanes(page, "Codex").last()).toContainText("Думает");
    codex.write("Пишу");
    await arrows(page, "Варианты сообщения").getByRole("button", { name: "Предыдущий вариант" }).click();
    // Who is at work goes on, and here nobody seems to be.
    await expect(strip(page)).toContainText("Codex тогда остановится.");
    await expect(lanes(page, "Codex").last()).not.toContainText("Думает");
    expect(core.member(codex.id).state).toBe("working");

    await send(page, "А в светлой?");
    await expect(last(page)).toContainText("А в светлой?");
    await expect(strip(page)).toHaveCount(0);
    expect(core.sent("/messages").at(-1)!.body.way).toMatch(/./);
    codex.say("В светлой тоже.");
    codex.finish();
    await expect(messages(page)).toHaveCount(3);
    await expect(lanes(page, "Codex").last()).toContainText("В светлой тоже.");
    await expect(arrows(page, "Варианты сообщения")).toContainText("1 из 2");
    await arrows(page, "Варианты сообщения").getByRole("button", { name: "Следующий вариант" }).click();
    await expect(last(page)).toContainText("Иначе");
    await expect(lanes(page, "Codex").last()).toContainText("Остановлено");
  });

  test("stays as it was when it is left with Escape, and what was changed since is named", async ({ page, core, isMobile }) => {
    await page.goto(`${core.url}/chat/safari`);
    const first = messages(page).first();
    await change(page, first);
    const form = page.getByRole("form", { name: "Изменение сообщения" });
    await expect(form.getByRole("checkbox", { name: "Вернуть файлы, какими они были до этого сообщения" })).not.toBeChecked();
    await form.getByRole("button", { name: "Какие файлы вернутся: 1 файл" }).click();
    await expect(form.getByRole("listitem")).toHaveText("src/limits-tabs.tsx");
    // The chat has become longer by that, and nobody has said anything.
    await expect(page.getByRole("button", { name: "Новое ниже" })).toHaveCount(0);
    await changeField(page).fill("");
    await expect(form.getByRole("button", { name: "Отправить" })).toBeDisabled();
    if (isMobile) await form.getByRole("button", { name: "Отмена" }).click();
    else await changeField(page).press("Escape");
    await expect(form).toHaveCount(0);
    await expect(first).toContainText("Посмотри на снимок");
    if (!isMobile) await expect(first.getByRole("button", { name: "Изменить сообщение" })).toBeFocused();
    expect(core.sent("/messages")).toHaveLength(0);
  });

  test("stops whoever still answers it, and says so before", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    await send(page, "Начинайте");
    const claude = core.actor("safari", 0);
    claude.write("Начал и");
    core.actor("safari", 1).finish();
    await expect(lanes(page, "Claude").last()).toContainText("Начал и");
    await change(page);
    const form = page.getByRole("form", { name: "Изменение сообщения" });
    await expect(form).toContainText("Claude ещё отвечает и остановится.");
    await changeField(page).fill("Стойте, лучше так");
    await form.getByRole("button", { name: "Остановить и отправить" }).click();
    await expect(last(page)).toContainText("Стойте, лучше так");
    await expect(lanes(page, "Claude").last()).toContainText("Думает");
    await arrows(page, "Варианты сообщения").getByRole("button", { name: "Предыдущий вариант" }).click();
    await expect(lanes(page, "Claude").last()).toContainText("Начал и");
  });

  test("is sent once more as it was, and what came after it can be brought back", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    const [first] = core.events.filter(({ chatId, body }) => chatId === "safari" && body.kind === "user");
    await openActs(page, messages(page).first());
    await act(page, "Отправить ещё раз").click();
    await expect(messages(page)).toHaveCount(1);
    await expect(lanes(page, "Claude")).toContainText("Думает");
    const { text, to } = first!.body as { text: string; to: string[] };
    expect(core.sent("/messages")[0]!.body).toMatchObject({ instead: first!.seq, text, to });
    await expect(arrows(page, "Варианты сообщения")).toContainText("2 из 2");
    await expect(page.getByText("Продолжение осталось в прежнем варианте.")).toBeVisible();
    await page.getByRole("button", { name: "Вернуть", exact: true }).click();
    await expect(messages(page)).toHaveCount(2);
    await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
  });

  test("stops nobody without a word when it is sent once more", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/video`);
    await openActs(page);
    await act(page, "Отправить ещё раз").click();
    const form = page.getByRole("form", { name: "Изменение сообщения" });
    await expect(form).toContainText("Claude ещё отвечает и остановится.");
    await expect(form.getByRole("button", { name: "Остановить и отправить" })).toBeEnabled();
    expect(core.sent("/messages")).toHaveLength(0);
  });

  test("goes before everything that waits, and that goes on after it", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/video`);
    const claude = core.actor("video");
    await send(page, "И проверь на большом файле");
    await expect(card(page)).toContainText("И проверь на большом файле");
    await change(page);
    await changeField(page).fill("Загрузка обрывается, найди причину и почини");
    await page.getByRole("button", { name: "Остановить и отправить" }).click();
    await expect(last(page)).toContainText("найди причину и почини");
    // The Mac has it now.
    await expect(arrows(page, "Варианты сообщения")).toContainText("2 из 2");
    await expect(messages(page)).toHaveCount(1);
    await expect(card(page)).toContainText("И проверь на большом файле");
    claude.say("Починил.");
    claude.finish();
    await expect(messages(page)).toHaveCount(2);
    await expect(last(page)).toContainText("И проверь на большом файле");
    await expect(card(page)).toHaveCount(0);
  });

  test("is changed also when it was read in the middle of an answer, and the first part of that stays", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/video`);
    const claude = core.actor("video");
    claude.finish();
    await send(page, "Проверь на телефонах");
    await expect.poll(() => core.member(claude.id).state).toBe("working");
    claude.write("Начал с Android.");
    const { waits } = core.sayTo("video", "И на iPad", [claude.id]) as { waits: string };
    core.line.sayNow(waits);
    claude.reads();
    claude.say("Учёл и iPad.");
    claude.finish();
    await expect(messages(page)).toHaveCount(3);
    await expect(lanes(page, "Claude").last()).toContainText("Учёл и iPad.");
    await change(page);
    await changeField(page).fill("И на iPhone");
    await page.getByRole("form", { name: "Изменение сообщения" }).getByRole("button", { name: "Отправить" }).click();
    await expect(last(page)).toContainText("И на iPhone");
    await expect(arrows(page, "Варианты сообщения")).toContainText("2 из 2");
    await expect(lanes(page, "Claude").nth(1)).toContainText("Начал с Android.");
    claude.say("Учёл и iPhone.");
    claude.finish();
    // Under the message that it is about, and not under the one before, whose answer has ended.
    await expect(lanes(page, "Claude").last()).toContainText("Учёл и iPhone.");
    await expect(lanes(page, "Claude").nth(1)).not.toContainText("Учёл");
    await arrows(page, "Варианты сообщения").getByRole("button", { name: "Предыдущий вариант" }).click();
    await expect(lanes(page, "Claude").last()).toContainText("Учёл и iPad.");
  });

  test("takes nothing out of sight when it was not delivered, and keeps its place also after a reload", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    const [first] = core.events.filter(({ chatId, body }) => chatId === "safari" && body.kind === "user");
    core.failures.push({ request: "/messages", how: "refuse", problem: "На диске нет места." });
    await change(page, messages(page).first());
    await changeField(page).fill("Иначе");
    await page.getByRole("form", { name: "Изменение сообщения" }).getByRole("button", { name: "Отправить" }).click();
    const told = "Не доставлено. На диске нет места. Это новый вариант сообщения «Посмотри на снимок";
    await expect(last(page)).toContainText(told);
    await expect(messages(page)).toHaveCount(3);
    await expect(lanes(page, "Codex").last()).toContainText("Не теряется");

    await expect.poll(() => core.state.begun.length, "it waits on the Mac").toBe(1);
    await page.reload();
    await expect(last(page)).toContainText("Не доставлено.");
    await expect(last(page)).toContainText("Это новый вариант сообщения «Посмотри на снимок");
    await last(page).getByRole("button", { name: "Отправить ещё раз" }).click();
    await expect(messages(page)).toHaveCount(1);
    await expect(last(page)).toContainText("Иначе");
    expect(core.sent("/messages").at(-1)!.body).toMatchObject({ instead: first!.seq, text: "Иначе" });
  });

  test("is put away when it was not delivered, and then nothing has changed", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    core.failures.push({ request: "/messages", how: "refuse", problem: "На диске нет места." });
    await change(page);
    await changeField(page).fill("Иначе");
    await page.getByRole("form", { name: "Изменение сообщения" }).getByRole("button", { name: "Отправить" }).click();
    await last(page).getByRole("button", { name: "Убрать" }).click();
    await expect(messages(page)).toHaveCount(2);
    await expect(last(page)).toContainText("Берём вариант Claude");
    await expect(arrows(page, "Варианты сообщения")).toHaveCount(0);
  });

  test("gets what is typed after a press on a name beside it, and not the field for the next one", async ({ page, core, isMobile }) => {
    await page.goto(`${core.url}/chat/safari`);
    await change(page);
    // A finger decides by itself whether the keyboard comes.
    if (isMobile) await changeField(page).click();
    const form = page.getByRole("form", { name: "Изменение сообщения" });
    await form.getByRole("button", { name: "Claude", exact: true }).click();
    await page.keyboard.type("!");
    await expect(changeField(page)).toHaveValue(/!/);
    await expect(messageBox(page)).toHaveValue("");
    // With the form gone the letters go where they always go.
    await form.getByRole("button", { name: "Отмена" }).click();
    await expect(form).toHaveCount(0);
    await page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name: "Claude", exact: true }).click();
    await page.keyboard.type("Ok");
    await expect(messageBox(page)).toHaveValue("Ok");
  });

  test("is still being changed after the page was loaded anew, with its words and its files", async ({ page, core }) => {
    core.keep("safari", { kind: "user", text: "Сравни", to: [core.actor("safari", 0).id], files: [{ id: "f1", name: "бриф.pdf", size: 2048 }] });
    await page.goto(`${core.url}/chat/safari`);
    await change(page);
    await changeField(page).fill("Сравни со старым");
    await page.reload();
    await expect(changeField(page)).toHaveValue("Сравни со старым");
    await expect(page.getByRole("form", { name: "Изменение сообщения" }).getByRole("listitem")).toContainText("бриф.pdf");
  });

  test("is reached with Escape, twice, and with the arrows", async ({ page, core, isMobile }) => {
    test.skip(isMobile, "a phone has no such keys");
    await page.goto(`${core.url}/chat/safari`);
    await expect(messageBox(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(messageBox(page)).toBeFocused();
    // Twice is twice at once, and whatever was before that is over by then.
    await page.waitForTimeout(1000);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    const button = (n: number) => messages(page).nth(n).getByRole("button", { name: "Изменить сообщение" });
    await expect(button(1)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(button(0)).toBeFocused();
    await expect(button(0)).toBeInViewport();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(messageBox(page)).toBeFocused();
    // With words in the field nobody wants to go anywhere.
    await page.keyboard.type("Слово");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(messageBox(page)).toBeFocused();
    await messageBox(page).fill("");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await expect(changeField(page)).toBeFocused();
    await page.keyboard.type(" Срочно.");
    await page.keyboard.press("Enter");
    await expect(last(page)).toContainText("не теряется на фоне. Срочно.");
    await expect(messageBox(page)).toBeFocused();
  });

  test("goes along with its files, and one of them can be left out", async ({ page, core }) => {
    const file = (id: string, name: string) => ({ id, name, size: 2048 });
    core.keep("safari", { kind: "user", text: "Сравни", to: [core.actor("safari", 0).id], files: [file("f1", "бриф.pdf"), file("f2", "смета.pdf")] });
    await page.goto(`${core.url}/chat/safari`);
    await change(page);
    const form = page.getByRole("form", { name: "Изменение сообщения" });
    await expect(form.getByRole("listitem")).toHaveCount(2);
    await form.getByRole("button", { name: "Убрать: бриф.pdf" }).click();
    await expect(form.getByRole("listitem")).toHaveCount(1);
  });
});

test.describe("the arrows between two versions stay under the hand, however long the other one is", () => {
  const long = Array.from({ length: 40 }, (_, n) => `Абзац ${n + 1}.`).join("\n\n");
  const answer = (page: Page) => lanes(page, "Claude").last();

  /** Claude answers as soon as it has been asked. */
  async function answers(page: Page, core: MockCore, words: string) {
    await expect(answer(page)).toContainText("Думает");
    const claude = core.actor("video");
    claude.say(words);
    claude.finish();
    await expect(answer(page)).toContainText(words.slice(-8));
  }

  /** To the version before, which is long, and back. */
  async function goThereAndBack(page: Page, name: string) {
    const place = async () => (await boxOf(arrows(page, name))).y;
    await expect(arrows(page, name)).toContainText("2 из 2");
    // The quick replies come a moment later and take their room at the end of the chat.
    await page.waitForTimeout(400);
    const before = await place();
    for (const [button, words] of [["Предыдущий вариант", "Абзац 40."], ["Следующий вариант", "Коротко."]] as const) {
      await arrows(page, name).getByRole("button", { name: button }).click();
      await expect(answer(page)).toContainText(words);
      await expect.poll(async () => Math.abs((await place()) - before)).toBeLessThan(3);
    }
  }

  test.beforeEach(async ({ page, core }) => {
    await page.goto(`${core.url}/chat/video`);
    core.actor("video").finish();
    await send(page, "Расскажи");
    await answers(page, core, long);
  });

  test("of a message, with everything that came after it", async ({ page, core }) => {
    await change(page);
    await changeField(page).fill("Расскажи коротко");
    await page.getByRole("form", { name: "Изменение сообщения" }).getByRole("button", { name: "Отправить" }).click();
    await answers(page, core, "Коротко.");
    await goThereAndBack(page, "Варианты сообщения");
  });

  test("of an answer", async ({ page, core }) => {
    await page.getByRole("button", { name: "Ответить заново: Claude" }).last().click();
    await answers(page, core, "Коротко.");
    await goThereAndBack(page, "Варианты ответа: Claude");
  });
});

test.describe("an answer", () => {
  test("is given anew by one, and those of the others stay", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/cases`);
    await expect(messages(page)).toHaveCount(1);
    const lane = lanes(page, "Antigravity");
    await lane.getByRole("button", { name: "Ответить заново: Antigravity" }).click();
    const antigravity = core.actor("cases", 2);
    await expect(lane).toContainText("Думает");
    expect(core.sent("/answer")[0]!.path).toContain(encodeURIComponent(antigravity.id));
    antigravity.say("Второй вариант текста.");
    antigravity.finish();
    await expect(lane).toContainText("Второй вариант текста.");
    await expect(lanes(page, "Claude Основная")).toContainText("Черновики в content/cases.");
    const versions = arrows(page, "Варианты ответа: Antigravity");
    await expect(versions).toContainText("2 из 2");
    const place = await boxOf(versions);
    await versions.getByRole("button", { name: "Предыдущий вариант" }).click();
    await expect(lane).toContainText("Мой вариант рядом");
    await expect(versions).toContainText("1 из 2");
    // The arrows stay under the hand, and with the keyboard one is still at them.
    expect(Math.abs((await boxOf(versions)).x - place.x)).toBeLessThan(2);
    await expect(versions.getByRole("button", { name: "Предыдущий вариант" })).toHaveAttribute("aria-disabled", "true");
    await expect(messages(page)).toHaveCount(1);
  });

  test("that is given anew takes what was said after it out of sight, and one press brings it back", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    const lane = lanes(page, "Claude").first();
    await lane.hover();
    await lane.getByRole("button", { name: "Ответить заново: Claude" }).click();
    await expect(messages(page)).toHaveCount(1);
    await expect(page.getByText("Продолжение осталось в прежнем варианте.")).toBeVisible();
    await page.getByRole("button", { name: "Вернуть", exact: true }).click();
    await expect(messages(page)).toHaveCount(2);
    await expect(lane).toContainText("Подложка тянется");
    await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
    expect(core.member(core.actor("safari", 0).id).state).toBe("idle");
  });

  test("is not given anew over the work of others without a word", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    await send(page, "Дальше");
    await expect(lanes(page, "Codex").last()).toContainText("Думает");
    const lane = lanes(page, "Claude").first();
    await lane.hover();
    await lane.getByRole("button", { name: "Ответить заново: Claude" }).click();
    await expect(page.getByText("Claude и Codex ещё отвечают и остановятся.")).toBeVisible();
    expect(core.sent("/answer")).toHaveLength(0);
    await page.getByRole("button", { name: "Ответить заново", exact: true }).click();
    await expect(messages(page)).toHaveCount(1);
    await expect(lane).toContainText("Думает");
    expect(core.member(core.actor("safari", 1).id).state).toBe("idle");
  });

  test("can be had from somebody who was not asked, also from one who is not in the chat yet", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    await openActs(page);
    await expect(act(page, "Спросить и Codex")).toHaveCount(0);
    await act(page, "Спросить и Claude").click();
    const claude = core.actor("safari", 0);
    await expect(lanes(page, "Claude").last()).toContainText("Думает");
    claude.say("Я бы проверил и рамку.");
    claude.finish();
    await expect(lanes(page, "Claude").last()).toContainText("Я бы проверил и рамку.");
    await expect(messages(page)).toHaveCount(2);

    await openActs(page);
    await act(page, "Спросить и Antigravity").click();
    await expect(lanes(page, "Antigravity")).toContainText("Думает");
    expect(core.chat("safari").members).toHaveLength(3);
    core.actor("safari", 2).say("А я о другом.");
    await expect(lanes(page, "Antigravity")).toContainText("А я о другом.");
    // Whoever has answered something later is not asked about the first message.
    await openActs(page, messages(page).first());
    await expect(page.getByRole("menuitem", { name: /^Спросить и (Claude|Codex)$/ })).toHaveCount(0);
  });

  test("changes on every device at once, and one that was away sees it when it is back", async ({ page, core, context }) => {
    await page.goto(`${core.url}/chat/safari`);
    const other = await context.newPage();
    await other.goto(`${core.url}/chat/safari`);
    await expect(messages(other)).toHaveCount(2);
    await change(page, messages(page).first());
    await changeField(page).fill("Начнём сначала");
    await page.getByRole("button", { name: "Отправить", exact: true }).first().click();
    await expect(messages(page)).toHaveCount(1);
    await expect(messages(other)).toHaveCount(1);
    await expect(messages(other)).toContainText("Начнём сначала");
    await expect(arrows(other, "Варианты сообщения")).toContainText("2 из 2");
    await other.close();
  });
});

test.describe("a chat of its own", () => {
  test("begins with what stands before a message, whose words wait in the field", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    await openActs(page);
    await act(page, "Новый чат отсюда").click();
    await expect(page).not.toHaveURL(/safari/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Новый чат");
    await expect(messages(page)).toHaveCount(1);
    await expect(messages(page)).toContainText("Посмотри на снимок");
    await expect(messageBox(page)).toHaveValue(/^Берём вариант Claude\./);
    // Nobody is asked before something is said there.
    expect(core.sent("/messages")).toHaveLength(0);
    await sendButton(page).click();
    await expect(messages(page)).toHaveCount(2);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Берём вариант Claude/);
    // It goes to the one who was asked there too.
    const { to } = core.sent("/messages")[0]!.body as { to: string[] };
    expect(to.map((id) => core.member(id).provider)).toEqual(["codex"]);

    // Each leads to the other, and the first one is as it was.
    await page.getByRole("paragraph").filter({ hasText: "Начало взято из чата" }).getByRole("link", { name: /^Подложка вкладки/ }).click();
    await expect(page).toHaveURL(/safari/);
    await expect(messages(page)).toHaveCount(2);
    await expect(lanes(page, "Codex").last()).toContainText("Не теряется");
    await page.getByRole("paragraph").filter({ hasText: "Отсюда отделился чат" }).getByRole("link").click();
    await expect(page).not.toHaveURL(/safari/);
  });

  test("goes on with everybody after an answer, or with the one who gave it", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    const lane = lanes(page, "Claude").first();
    await openAnswerActs(page, "Claude", lane);
    await act(page, "Новый чат только с Claude").click();
    await expect(page).not.toHaveURL(/safari/);
    await expect(messages(page)).toHaveCount(1);
    await expect(messageBox(page)).toHaveValue("");
    await expect(messageBox(page)).toHaveAttribute("placeholder", "Сообщение для Claude");
    // The answer of the one who has not come along can still be read, under its name.
    await expect(lanes(page, "Codex")).toContainText("Нашёл то же место");
    expect(core.sent("/branch")[0]!.body).toMatchObject({ answers: true, only: core.actor("safari", 0).id });
    core.failures.push({ request: "/branch", how: "refuse", problem: "Чат в корзине. Верни его, чтобы продолжить" });
    await openAnswerActs(page, "Claude");
    await act(page, "Новый чат отсюда").click();
    await expect(page.getByText("Новый чат не получился. Чат в корзине.")).toBeVisible();
  });
});

test("in the trash an old message can only be copied", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/thrown`);
  await openActs(page);
  await expect(page.getByRole("menuitem")).toHaveText(["Скопировать сообщение"]);
  await page.keyboard.press("Escape");
  await expect(sendButton(page)).toHaveCount(0);
});
