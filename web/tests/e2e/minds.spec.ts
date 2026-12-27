import type { Locator, Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { modelsOfClaude } from "../mock/minds.ts";
import { antigravityOwn, chat, claudeOwn, claudeWork, codexOwn, Scribe } from "../mock/world.ts";
import { hindrances, pastTheEdge } from "./checks.ts";
import { expect, isWide, test } from "./setup.ts";
import { lanes, messageBox, send, setUp } from "./steps.ts";

/** At the field: what works, for those who listen as well. */
const button = (page: Page) => page.getByRole("button", { name: /^Модель и сколько думать/ });
const panel = (page: Page) => page.getByRole("dialog", { name: "Модель и сколько думать" });
const scale = (page: Page, whose = "") => panel(page).getByRole("radiogroup", { name: `Сколько думать${whose}`, exact: true });
const models = (page: Page) => panel(page).getByRole("radiogroup", { name: "Модель", exact: true });
const step = (of: Locator, name: string) => of.getByRole("radio", { name, exact: true });
const asked = (core: MockCore) => core.sent("PATCH /api/members").map(({ body }) => body);
const mind = (core: MockCore, chat: string) => core.chat(chat).members.map(({ model, effort }) => ({ model, effort }));
const says = (what: string) => `Модель и сколько думать. ${what}`;
const PRICE = "С другой моделью разговор читается заново, и это стоит лимита.";

test("what works stands at the field, and one press changes how hard it thinks", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  // Nobody has chosen anything, and it is said by its name and not as "default".
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.6 Medium"));
  await expect(button(page)).toContainText("Medium");
  await button(page).click();
  await expect(scale(page).getByRole("radio")).toHaveCount(5);
  await expect(step(scale(page), "Medium")).toBeChecked();
  await expect(step(scale(page), "Medium")).toBeFocused();
  await expect(step(models(page), "Opus 5.6 Для сложных и обычных задач")).toBeChecked();
  await expect(panel(page)).toContainText("Так настроен Claude Code.");

  // Shown at once, before the Mac has answered, and there is nothing to save.
  const letGo = core.hold("PATCH /api/members");
  await step(scale(page), "Max").click();
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.6 Max"));
  await expect(panel(page)).toContainText("Думает столько, сколько может.");
  await expect(panel(page)).toContainText("Только в этом чате. Обычно Opus 5.6 · Medium.");
  letGo();
  await expect.poll(() => mind(core, "video")).toEqual([{ model: undefined, effort: "max" }]);
  await panel(page).getByRole("button", { name: "Как обычно" }).click();
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.6 Medium"));
  await expect.poll(() => mind(core, "video")).toEqual([{ model: undefined, effort: undefined }]);
});

test("another model keeps the effort as far as it can, and older ones are one press away", async ({ page, core }) => {
  core.setAccount(core.chat("video").members[0]!.accountId, { models: modelsOfClaude() });
  await page.goto(`${core.url}/chat/video`);
  await button(page).click();
  await step(scale(page), "Extra high").click();
  await expect(models(page).getByRole("radio")).toHaveCount(6);
  await panel(page).getByRole("button", { name: "Ещё 3 модели" }).click();
  await models(page).getByRole("radio", { name: /^Opus 4\.6/ }).click();
  // It has four steps, and the next one below is taken.
  await expect(scale(page).getByRole("radio")).toHaveCount(4);
  await expect(panel(page)).toContainText("Extra high у этой модели нет, взято ближайшее.");
  await expect(button(page)).toHaveAccessibleName(says("Opus 4.6 High"));
  await models(page).getByRole("radio", { name: /^Haiku 4\.5/ }).click();
  await expect(scale(page)).toHaveCount(0);
  await expect(panel(page)).toContainText("Сколько думать, эта модель выбирать не даёт.");
  await expect(button(page)).toHaveAccessibleName(says("Haiku 4.5"));
  await models(page).getByRole("radio", { name: /^Opus 5\.5/ }).click();
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.5 Extra high"));
  await expect.poll(() => mind(core, "video")).toEqual([{ model: "opus", effort: "xhigh" }]);
});

test("one press makes it usual for all new chats, another one for those that are there, and that can be undone", async ({ page, core }) => {
  core.setMember(core.chat("safari").members[0]!.id, { effort: "low" });
  await page.goto(`${core.url}/chat/video`);
  await button(page).click();
  await step(scale(page), "Max").click();
  await panel(page).getByRole("button", { name: "Так во всех новых чатах" }).click();
  await expect(panel(page)).toContainText("Теперь так обычно: в новых чатах и там, где не выбрано другое.");
  await expect.poll(() => core.state.settings.minds).toEqual({ claude: { effort: "max" } });
  // This one goes along with the usual one from now on.
  await expect.poll(() => mind(core, "video")).toEqual([{ model: undefined, effort: undefined }]);
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.6 Max"));

  await expect(panel(page)).not.toContainText(PRICE);
  await panel(page).getByRole("button", { name: "И в 1 чате, где сейчас другое" }).click();
  await expect.poll(() => mind(core, "safari")[0]).toEqual({ model: undefined, effort: undefined });
  await expect(page.getByText("Теперь как обычно ещё в 1 чате. Все сообщения на месте.")).toBeVisible();
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect.poll(() => mind(core, "safari")[0]).toEqual({ model: undefined, effort: "low" });

  await page.goto(`${core.url}/new`);
  await expect(button(page)).toHaveAccessibleDescription(/Claude Основная: Opus 5\.6 · Max/);
});

test("a chat that has begun keeps its model when another one becomes usual, and one press brings it along when its price is known", async ({ page, core }) => {
  core.actor("video").finish();
  const old = core.state.chats.filter(({ id, deletedAt, members }) => id !== "video" && !deletedAt && members.some(({ provider, keeps }) => provider === "claude" && keeps));
  expect(old.length).toBeGreaterThan(1);
  await page.goto(`${core.url}/chat/video`);
  await button(page).click();
  await models(page).getByRole("radio", { name: /^Fable 5\.2/ }).click();
  await expect(panel(page)).toContainText(`Только в этом чате. Обычно Opus 5.6 · Medium. ${PRICE}`);
  await panel(page).getByRole("button", { name: "Так во всех новых чатах" }).click();
  await expect.poll(() => core.state.settings.minds).toEqual({ claude: { model: "fable" } });
  await expect(panel(page)).toContainText(`Теперь так обычно. В начатых чатах модель остаётся прежней. ${PRICE}`);
  // Here it was chosen, so here it is.
  await expect(button(page)).toHaveAccessibleName(says("Fable 5.2 High"));
  await expect.poll(() => mind(core, "video")).toEqual([{ model: "fable", effort: undefined }]);
  expect(core.minds.of(core.chat("safari").members[0]!)).toEqual({ model: "claude-opus-5-6", effort: "medium" });

  await panel(page).getByRole("button", { name: `И в ${old.length} чатах, где сейчас другое` }).click();
  await expect.poll(() => mind(core, "safari")[0]).toEqual({ model: "fable", effort: undefined });
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect.poll(() => mind(core, "safari")[0]).toEqual({ model: "claude-opus-5-6", effort: undefined });
});

test("in an old chat it is seen what is usual by now, and that is one press away", async ({ page, core }) => {
  core.state.settings.minds = { claude: { model: "fable" }, codex: { effort: "high" } };
  await page.goto(`${core.url}/chat/safari`);
  await expect(button(page)).toHaveAccessibleDescription("Claude: Opus 5.6 · Medium. Codex: GPT-6 Codex · High");
  await button(page).click();
  await expect(panel(page)).toContainText("Как и было в этом разговоре. Обычно Claude: Fable 5.2 · High.");
  await panel(page).getByRole("button", { name: "Как обычно" }).click();
  await expect(button(page)).toHaveAccessibleDescription("Claude: Fable 5.2 · High. Codex: GPT-6 Codex · High");
  await expect(panel(page)).toContainText(`Как обычно у тебя. ${PRICE}`);
  await expect.poll(() => mind(core, "safari")).toEqual([
    { model: "fable", effort: undefined },
    { model: undefined, effort: undefined },
  ]);
});

test("an old chat says which model it goes on with, and what one sees there is what becomes usual", async ({ page, core }) => {
  core.actor("video").finish();
  core.setMember(core.chat("video").members[0]!.id, { keeps: { model: "opus", effort: "xhigh" } });
  await page.goto(`${core.url}/chat/video`);
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.5 Extra high"));
  await button(page).click();
  await expect(panel(page)).toContainText("Как и было в этом разговоре. Обычно Opus 5.6 · Medium.");
  await expect(panel(page)).not.toContainText(PRICE);
  await step(scale(page), "Max").click();
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.5 Max"));
  await expect(panel(page)).toContainText("Только в этом чате. Обычно Opus 5.6 · Medium.");
  await panel(page).getByRole("button", { name: "Так во всех новых чатах" }).click();
  await expect.poll(() => core.state.settings.minds).toEqual({ claude: { model: "opus", effort: "max" } });
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.5 Max"));
});

test("a new chat begins as usual, and what is chosen in it goes along with it", async ({ page, core }) => {
  core.state.settings.minds = { claude: { effort: "max" } };
  await page.goto(`${core.url}/new`);
  const codex = page.getByRole("checkbox", { name: "Codex Основная" });
  if (await codex.isChecked()) await codex.uncheck();
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.6 Max"));
  await expect(page.getByRole("checkbox", { name: "Claude Основная" })).toHaveAccessibleDescription(/Opus 5\.6 · Max$/);
  await button(page).click();
  await models(page).getByRole("radio", { name: /^Sonnet 5\.6/ }).click();
  await step(scale(page), "High").click();
  await page.keyboard.press("Escape");
  await page.getByRole("textbox", { name: "С чего начать" }).fill("Собери стенд");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(page).toHaveURL(/\/chat\//);
  const { members } = core.sent("POST /api/chats")[0]!.body as { members: unknown[] };
  expect(members).toEqual([{ accountId: "claude/own", model: "claude-sonnet-5-6", effort: "high", mode: "auto" }]);
  await expect(button(page)).toHaveAccessibleName(says("Sonnet 5.6 High"));

  // And the next one is as usual again: no single chat decides that.
  await page.goto(`${core.url}/new`);
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.6 Max"));
});

for (const [where, width, height] of [["on a phone that lies on its side", 844, 390], ["in a low window", 1280, 420]] as const) {
  test(`${where} nothing in the panel lies on anything else, and all of it can be reached`, async ({ page, core }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`${core.url}/chat/video`);
    await button(page).click();
    // Then it is as high as it can be: with two more buttons.
    await step(scale(page), "Max").check({ force: true });
    const forAll = panel(page).getByRole("button", { name: "Так во всех новых чатах" });
    await expect(forAll).toBeAttached();
    const over = await panel(page).evaluate((one) => {
      const parts = [...one.querySelectorAll("[role=radiogroup], p, button")].filter((part) => part.closest("[role=radiogroup]") === null || part.matches("[role=radiogroup]"));
      const boxes = parts.map((part) => ({ said: part.textContent!.slice(0, 30), ...part.getBoundingClientRect().toJSON() }) as DOMRect & { said: string });
      return boxes.flatMap((box, place) => boxes.slice(place + 1).filter((next) => next.top < box.bottom - 1 && next.bottom > box.top + 1 && next.left < box.right && next.right > box.left).map((next) => `${box.said} | ${next.said}`));
    });
    expect(over).toEqual([]);
    const lines = await panel(page).locator(".h-px").evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height));
    expect(lines).toEqual([1, 1]);
    // The panel is drawn anew when news of the limits come, and then the button is another one.
    await expect(async () => {
      await forAll.scrollIntoViewIfNeeded({ timeout: 1000 });
      await expect(forAll).toBeInViewport({ ratio: 1, timeout: 500 });
    }).toPass();
  });
}

test("in the middle of an answer it counts from the next message, and that is said", async ({ page, core }) => {
  core.actor("video").finish();
  await page.goto(`${core.url}/chat/video`);
  await send(page, "Сколько это займёт?");
  await expect.poll(() => core.chat("video").members[0]!.state).toBe("working");
  await expect(lanes(page, "Claude").last().getByRole("banner").or(lanes(page, "Claude").last().locator("header"))).toContainText("Opus 5.6 · Medium");
  await button(page).click();
  await step(scale(page), "Max").click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Claude допишет на Medium. Со следующего сообщения будет Max.")).toBeVisible();
  core.actor("video").finish();
  await expect(page.getByText("Claude допишет на Medium.")).toHaveCount(0);
  // At the answer stands what has written it, whatever was chosen since.
  await expect(lanes(page, "Claude").last().locator("header")).toContainText("Opus 5.6 · Medium");
  await send(page, "А теперь?");
  await expect(lanes(page, "Claude").last().locator("header")).toContainText("Opus 5.6 · Max");
});

test("several who answer are all in one place, each with its own scale", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(button(page)).toHaveAccessibleName(says("Medium · Medium"));
  await expect(button(page)).toHaveAccessibleDescription("Claude: Opus 5.6 · Medium. Codex: GPT-6 Codex · Medium");
  if (isWide(page.viewportSize()?.width)) await expect(button(page)).toHaveText("Medium · Medium");
  await button(page).click();
  await step(scale(page, ": Claude"), "Max").click();
  await step(scale(page, ": Codex"), "High").click();
  await panel(page).getByRole("button", { name: "Codex: Модель GPT-6 Codex" }).click();
  await panel(page).getByRole("radio", { name: /^GPT-6 Luna/ }).click();
  await expect.poll(() => mind(core, "safari")).toEqual([
    { model: undefined, effort: "max" },
    { model: "gpt-6-luna", effort: "high" },
  ]);
  await expect(button(page)).toHaveAccessibleName(says("Max · High"));
  await expect(button(page)).toHaveAccessibleDescription("Claude: Opus 5.6 · Max. Codex: GPT-6 Luna · High");
  await panel(page).getByRole("button", { name: "Так во всех новых чатах" }).click();
  await expect.poll(() => core.state.settings.minds).toEqual({ claude: { effort: "max" }, codex: { model: "gpt-6-luna", effort: "high" } });
  await page.keyboard.press("Escape");

  // Only who is asked is changed, as with the mode.
  await page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name: "Claude" }).click();
  await expect(button(page)).toHaveAccessibleName(says("GPT-6 Luna High"));
  expect(await pastTheEdge(page)).toEqual({ past: [], sideways: [] });
  if (isMobile) await expect(button(page)).toBeInViewport();
});

test("a message waits until the Mac knows the choice, and does not go when it refuses", async ({ page, core }) => {
  core.actor("video").finish();
  await page.goto(`${core.url}/chat/video`);
  await button(page).click();
  const letGo = core.hold("PATCH /api/members");
  await step(scale(page), "Max").click();
  await page.keyboard.press("Escape");
  await send(page, "Проверь ещё раз");
  await page.waitForTimeout(200);
  expect(core.sent("POST /api/chats/video/messages")).toHaveLength(0);
  letGo();
  await expect.poll(() => core.sent("POST /api/chats/video/messages").length).toBe(1);
  expect(core.member(core.chat("video").members[0]!.id).works).toEqual({ model: "claude-opus-5-6", effort: "max" });

  // A no of the Mac: what stands at the field is what holds, and nobody answers with something else than was chosen.
  core.actor("video").finish();
  await button(page).click();
  const refuse = core.hold("PATCH /api/members");
  core.failures.push({ request: "PATCH /api/members", how: "refuse", problem: "Claude занят." });
  await step(scale(page), "Low").click();
  await page.keyboard.press("Escape");
  await send(page, "И ещё раз");
  refuse();
  await expect(page.getByRole("alert").filter({ hasText: "Не доставлено. Модель не сменилась." })).toBeVisible();
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.6 Max"));
  expect(core.sent("POST /api/chats/video/messages")).toHaveLength(1);
});

test("the keys open it from the field, the arrows choose, and Enter leads back into the message", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no such keys");
  await page.goto(`${core.url}/chat/video`);
  await messageBox(page).fill("Пока пишу");
  await page.keyboard.press("ControlOrMeta+Shift+KeyE");
  await expect(step(scale(page), "Medium")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(step(scale(page), "Extra high")).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toHaveCount(0);
  await expect(messageBox(page)).toBeFocused();
  await expect.poll(() => mind(core, "video")).toEqual([{ model: undefined, effort: "xhigh" }]);
  expect(core.sent("POST /api/chats/video/messages")).toHaveLength(0);
});

test("the commands of the terminal do here what they do there, and no agent hears them", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  await send(page, "/effort max");
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.6 Max"));
  await expect(messageBox(page)).toHaveValue("");
  await send(page, "/model sonnet 5.6");
  await expect(button(page)).toHaveAccessibleName(says("Sonnet 5.6 Max"));
  await messageBox(page).click();
  await page.keyboard.type("/effo");
  await page.getByRole("option", { name: /^\/effort/ }).click();
  await expect(panel(page)).toBeVisible();
  await expect(messageBox(page)).toHaveValue("");
  expect(core.sent("POST /api/chats/video/messages")).toHaveLength(0);
});

test("after the update one line at the first field says how hard it thinks now, with one press for the most, and never again", async ({ page, core }) => {
  core.state.settings.mindsAreNew = true;
  await page.goto(`${core.url}/chat/video`);
  const line = page.getByRole("status").filter({ hasText: "Теперь выбираешь ты." });
  await expect(line).toContainText("Claude сейчас думает на Medium");
  await expect(line).toContainText("Так настроен Claude Code. Теперь выбираешь ты. Чем выше, тем дольше ждать и тем быстрее уходит лимит.");
  await expect.poll(() => core.state.settings.mindsAreNew ?? null).toBeNull();
  await expect(line).toBeVisible();
  await line.getByRole("button", { name: "Пусть думает на Max" }).click();
  await expect.poll(() => core.state.settings.minds).toEqual({ claude: { effort: "max" } });
  await expect(line).toHaveCount(0);
  await expect(button(page)).toHaveAccessibleName(says("Opus 5.6 Max"));
  await page.goto(`${core.url}/chat/safari`);
  await expect(button(page)).toHaveAccessibleDescription(/Claude: Opus 5\.6 · Max/);
  await expect(line).toHaveCount(0);
});

test("on the smallest phone the way to close that line stands beside its words", async ({ page, core }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  core.state.settings.mindsAreNew = true;
  await page.goto(`${core.url}/chat/safari`);
  const line = page.getByRole("status").filter({ hasText: "Теперь выбираешь ты." });
  const [words, cross, most] = [line.getByText("Сейчас Claude и Codex думают на Medium"), line.getByRole("button", { name: "Закрыть" }), line.getByRole("button", { name: /^Пусть/ })];
  const [at, beside, below] = await Promise.all([words, cross, most].map(async (one) => (await one.boundingBox())!));
  expect(beside!.x).toBeGreaterThan(at!.x + 100);
  expect(beside!.y).toBeLessThan(at!.y + at!.height);
  expect(below!.y).toBeGreaterThan(beside!.y + beside!.height);
});

test("of several it says each, and offers the most only to those who think less", async ({ page, core }) => {
  core.state.settings.mindsAreNew = true;
  await page.goto(`${core.url}/chat/safari`);
  const line = page.getByRole("status").filter({ hasText: "Теперь выбираешь ты." });
  await expect(line).toContainText("Сейчас Claude и Codex думают на Medium");
  await expect(line.getByRole("button", { name: "Пусть все думают на Max" })).toBeVisible();
  core.setAccount("codex/own", { models: core.state.accounts.find(({ id }) => id === "codex/own")!.models.map((model) => ({ ...model, usual: "max" })) });
  await expect(line).toContainText("Сейчас Claude думает на Medium, Codex на Max");
  await line.getByRole("button", { name: "Пусть Claude думает на Max" }).click();
  await expect.poll(() => core.state.settings.minds).toEqual({ claude: { effort: "max" } });
  await expect.poll(() => core.state.settings.mindsAreNew ?? null).toBeNull();
});

test("it waits behind the news of the version, and is there at the field to which they lead", async ({ page, core }) => {
  Object.assign(core.state.settings, { mindsAreNew: true, seenVersion: "0.16.1" });
  Object.assign(core, { app: { atLogin: false }, version: "0.17.0", isUpdated: true });
  await page.goto(`${core.url}/chat/video`);
  const news = page.getByRole("dialog", { name: "Горыныч обновился" });
  await expect(news).toBeVisible();
  await page.waitForTimeout(2600);
  expect(core.state.settings.mindsAreNew, "nobody has read it there").toBe(true);
  await news.getByRole("link", { name: "Показать: Max можно сделать обычным" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Теперь выбираешь ты." })).toBeVisible();
  await expect.poll(() => core.state.settings.mindsAreNew ?? null).toBeNull();
});

test("in the settings one line for each program says what is usual, and brings the other chats along", async ({ page, core }) => {
  core.setMember(core.chat("safari").members[0]!.id, { model: "haiku" });
  await page.goto(`${core.url}/settings/chats`);
  const claude = page.getByRole("button", { name: "Модель и сколько думать: Claude: Opus 5.6 · Medium" });
  await expect(page.getByText("Так настроен Claude Code. Другое сейчас в 1 чате.", { exact: true })).toBeVisible();
  await claude.click();
  await step(scale(page), "Max").click();
  await models(page).getByRole("radio", { name: /^Fable 5\.2/ }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => core.state.settings.minds).toEqual({ claude: { model: "fable", effort: "max" } });
  // Now it is another one for all that have begun, and that has its price.
  await expect(page.getByText(PRICE)).toBeVisible();
  await page.getByRole("button", { name: "Сделать как обычно: Claude" }).click();
  await expect.poll(() => mind(core, "safari")[0]).toEqual({ model: "fable", effort: undefined });
  await expect(page.getByText(PRICE)).toHaveCount(0);
  await page.getByRole("button", { name: "Модель и сколько думать: Claude: Fable 5.2 · Max" }).click();
  await panel(page).getByRole("button", { name: "Как настроен Claude Code" }).click();
  await expect.poll(() => core.state.settings.minds ?? null).toBeNull();
});

test("the same choice stands wherever a member is set up", async ({ page, core }) => {
  await page.goto(`${core.url}/new`);
  await setUp(page, "Claude Основная");
  await page.getByRole("button", { name: /^Модель и сколько думать: Claude Основная:/ }).click();
  await step(scale(page), "Low").click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("checkbox", { name: "Claude Основная" })).toHaveAccessibleDescription(/Opus 5\.6 · Low$/);
});

test("in a narrow head the model is read whole, and the account gives way unless there are two of one program", async ({ page, core, isMobile }) => {
  // Two answers beside each other on a small Mac are as wide as one on a phone.
  if (!isMobile) await page.setViewportSize({ width: 800, height: 700 });
  for (const one of [chat("two", "Двое из одной программы", [claudeOwn(), claudeWork()]), chat("three", "Все трое", [claudeOwn(), codexOwn(), antigravityOwn()])]) {
    const scribe = new Scribe(Date.now() - 3_600_000).ask(one, "Кто быстрее?");
    for (const member of one.members) scribe.answer(member, "Я.").end(member);
    const last = core.lastSeq;
    core.events.push(...scribe.events.map((event) => ({ ...event, seq: last + event.seq })));
    core.state.chats.push(one);
  }
  const head = (name: string) => lanes(page, name).last().locator("header");
  /** Whether its words are there, and all of them: a hair too little room, and the last ones become three dots. */
  const seenOf = (place: Locator) =>
    place.evaluate((one) => {
      const words = document.createRange();
      words.selectNodeContents(one.querySelector(".font-semibold") ?? one);
      const [room, wanted] = [one.getBoundingClientRect().width, words.getBoundingClientRect().width];
      return { isSeen: room > 1, isWhole: wanted <= room + 0.01 };
    });

  await page.goto(`${core.url}/chat/safari`);
  await expect(head("Claude")).toBeVisible();
  expect(await seenOf(head("Claude").getByText("Opus 5.6 · Medium"))).toEqual({ isSeen: true, isWhole: true });
  // Those who listen still hear whose it is.
  await expect(head("Claude").getByRole("heading")).toHaveAccessibleName("Claude Основная");
  expect((await seenOf(head("Claude").getByText("Основная"))).isSeen).toBe(false);

  await page.goto(`${core.url}/chat/two`);
  for (const name of ["Основная", "Работа"]) {
    await expect(head(`Claude ${name}`)).toBeVisible();
    expect((await head(`Claude ${name}`).getByText(name).boundingBox())!.width).toBeGreaterThan(20);
  }

  // The marks of two others want room as well. Then the model is cut, and never the name or the time.
  await page.goto(`${core.url}/chat/three`);
  for (const name of ["Claude", "Codex", "Antigravity"]) {
    await expect(head(name)).toBeVisible();
    expect(await seenOf(head(name).locator("h2 .truncate")), name).toEqual({ isSeen: true, isWhole: true });
    expect(await seenOf(head(name).locator("time")), `when ${name} has answered`).toEqual({ isSeen: true, isWhole: true });
  }
});

test("it can be read and led by everybody, on every width", async ({ page, core }) => {
  for (const chat of ["video", "safari"]) {
    await page.goto(`${core.url}/chat/${chat}`);
    await button(page).click();
    await expect(panel(page)).toBeVisible();
    expect(await hindrances(page, "[role=dialog]")).toEqual([]);
    expect(await pastTheEdge(page)).toEqual({ past: [], sideways: [] });
  }
  expect(asked(core)).toEqual([]);

  // On a phone its words stand on two lines, and it is still called as it looks.
  await page.keyboard.press("Escape");
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 740 });
    for (const chat of ["video", "safari"]) {
      await page.goto(`${core.url}/chat/${chat}`);
      await expect(button(page)).toBeVisible();
      expect(await hindrances(page, "form"), `${chat} at ${width} px`).toEqual([]);
      expect(await pastTheEdge(page), `${chat} at ${width} px`).toEqual({ past: [], sideways: [] });
    }
  }
});
