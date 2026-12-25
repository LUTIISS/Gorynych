import { act, catchCopies, openActs, openAnswerActs } from "./message-steps.ts";
import { expect, test } from "./setup.ts";
import { boxOf, lanes, messageBox, messages, send } from "./steps.ts";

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
  await expect(ofMessage).toBeFocused();
  await expect.poll(() => seen(ofMessage)).toBe("1");
  expect(await shape()).toEqual(before);
});
