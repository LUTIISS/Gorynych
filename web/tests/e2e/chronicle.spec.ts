import type { Page } from "@playwright/test";
import type { Chronicle } from "../../src/api/types.ts";
import type { MockCore } from "../mock/core.ts";
import { someChronicle } from "../mock/chronicle.ts";
import { word } from "../mock/language.ts";
import { thing } from "./chronicle-places.ts";
import { expect, isWide, test } from "./setup.ts";

// What was done together, as gingerbreads: the shelf, one in the hand, and how a chat tells of a new one.

const has = (core: MockCore, chronicle: Chronicle, settings: Record<string, unknown> = {}) => {
  core.chronicle = chronicle;
  core.state.settings = { ...core.state.settings, ...settings };
};
/** Three of them, one of a version that this page does not know, and one that bakes. */
const some = (): Chronicle => ({ ...someChronicle(), done: [...someChronicle().done, { id: "of a newer version", at: new Date(0).toISOString(), chatId: "safari" }] });

const bun = () => word("Колобок", "The runaway bun");
const card = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(name) });
const inTheHand = (page: Page, name = "Колобок", en = "The runaway bun") => page.getByRole("dialog", { name: word(name, en) });
const onTheBack = () => word(/^На обороте: .*Я от Claude ушёл, я от Codex ушёл, к Antigravity пришёл/, /^On the back: .*I ran away from Claude, I ran away from Codex, and came to Antigravity/);
const flat = (page: Page, id: string) => page.locator(`[data-shelf] [data-biscuit="${id}"]`);

test("the chronicle shows what was done, what still bakes, and keeps quiet about the rest", async ({ page, core }) => {
  has(core, some(), { chronicleSeen: ["fish", "check"], chronicleTold: ["fish", "check", "bun"] });
  await page.goto(`${core.url}/chronicle`);
  const shelf = page.getByRole("list").filter({ has: card(page, bun()) });
  await expect(shelf.getByRole("listitem")).toHaveCount(3);
  await expect(shelf.getByRole("listitem").first()).toContainText(bun());
  // Only what was not here the last time is new, and a look at the page is enough for that.
  await expect(shelf.getByText(word("Новое", "New"), { exact: true })).toHaveCount(1);
  await expect.poll(() => core.state.settings.chronicleSeen).toEqual(["bun", "fish", "check"]);

  const oven = page.getByRole("region", { name: word("В печи", "In the oven") });
  await expect(oven.getByRole("listitem")).toHaveCount(2);
  await expect(oven).toContainText(word("21 коммит из 33", "21 commits of 33"));
  await expect(oven).toContainText(word("Пока без имени", "No name yet"));
  const boxes = page.getByRole("region", { name: word("Не открывать", "Do not open") });
  await expect(boxes.locator("svg")).toHaveCount(12 - 3 - 2);
  // They stay shut, but there is an answer.
  await boxes.locator("svg").nth(1).click();
  await expect(boxes).toContainText(word("ПРОСИЛИ ЖЕ", "WE DID ASK"));
  await boxes.locator("svg").nth(1).click();
  await expect(boxes).toContainText(word("НУ ПРАВДА", "NO, REALLY"));
  await expect(boxes).not.toContainText(word("НУ ПРАВДА", "NO, REALLY"));
  await expect(boxes.locator("svg")).toHaveCount(12 - 3 - 2);

  // Whoever does not want to wait sees all of it, and can hide it again.
  await page.getByRole("button", { name: word("Открыть всё сразу", "Open everything at once") }).click();
  await expect(page.locator("[data-shelf]").getByRole("listitem")).toHaveCount(12);
  await expect(oven).toBeHidden();
  await page.getByRole("button", { name: word("Спрятать, чего ещё не было", "Hide what has not happened yet") }).click();
  await expect(page.locator("[data-shelf]").getByRole("listitem")).toHaveCount(3);
  await expect.poll(() => core.state.settings.chronicle).toBeUndefined();
});

test("a press takes one into the hand, it can be turned over, and it goes back to its place", async ({ page, core }) => {
  has(core, some(), { chronicleSeen: [] });
  await page.goto(`${core.url}/chronicle`);
  await card(page, bun()).click();
  await expect(inTheHand(page)).toBeVisible();
  await expect(page).toHaveURL(/open=deed&for=bun/);
  await expect(thing(page)).toBeFocused();
  await expect(thing(page)).toHaveAccessibleName(new RegExp(word("Колобок. Долго ловили", "The runaway bun. Two hunted")));
  // While it is in the hand its place on the shelf is empty, unless this browser can only show a picture of it.
  await expect.poll(async () => (await page.locator("canvas").count()) === 0 || (await flat(page, "bun").isHidden())).toBe(true);
  // The thing draws its own table. The brown one under it is only for a browser without a thing, or it would lie on the shelf like a sheet while the thing flies.
  const brown = () => thing(page).evaluate((table) => getComputedStyle(table, "::before").opacity);
  await expect.poll(async () => `${await page.locator("canvas").count()} thing, brown ${await brown()}`).toMatch(/^(0 thing, brown 1|1 thing, brown 0)$/);

  await page.keyboard.press("Enter");
  await expect(thing(page)).toHaveAccessibleName(onTheBack());
  await page.getByRole("dialog").getByRole("button", { name: word("Перевернуть", "Turn over") }).click();
  await expect(thing(page)).toHaveAccessibleName(new RegExp(word("^Колобок", "^The runaway bun")));

  await page.keyboard.press("Escape");
  await expect(inTheHand(page)).toBeHidden();
  await expect(page).toHaveURL(/\/chronicle$/);
  await expect(flat(page, "bun")).toBeVisible();
  await expect(card(page, bun())).toBeFocused();
});

test("a step back closes it as well, and a link to one opens it", async ({ page, core }) => {
  has(core, some(), { chronicleSeen: [] });
  await page.goto(`${core.url}/chronicle`);
  await card(page, word("Золотая рыбка", "The golden fish")).click();
  await expect(inTheHand(page, "Золотая рыбка", "The golden fish")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(flat(page, "fish")).toBeVisible();

  await page.goto(`${core.url}/chronicle?open=deed&for=check`);
  const check = inTheHand(page, "Доверяй, но проверяй", "Trust, but verify");
  await expect(check).toBeVisible();
  // Its chat is in the bin, so there is no way to it, and a press beside closes the window.
  await expect(check.getByRole("link")).toHaveCount(0);
  await page.mouse.click(4, 4);
  await expect(check).toBeHidden();
});

test("on its back stands the chat it comes from, and a press leads there", async ({ page, core }) => {
  has(core, some(), { chronicleSeen: [] });
  await page.goto(`${core.url}/chronicle?open=deed&for=bun`);
  await thing(page).press("Enter");
  await expect(thing(page)).toHaveAccessibleName(new RegExp(word("Чат «Подложка вкладки", "Chat “Tab highlight")));
  await inTheHand(page).getByRole("link", { name: word("Открыть чат", "Open the chat") }).click();
  await expect(page).toHaveURL(/\/chat\/safari$/);
});

test("the picture for others lies in the clipboard, with nothing on it that is only the person's", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has a sheet of its own for that");
  has(core, some(), { chronicleSeen: [] });
  await page.goto(`${core.url}/chronicle?open=deed&for=bun`);
  await thing(page).press("Enter");
  await expect(thing(page)).toHaveAccessibleName(onTheBack());
  test.skip((await page.locator("canvas").count()) === 0, "without a graphics chip there is no thing to take a picture of");
  await page.evaluate(() => {
    navigator.clipboard.write = async ([item]) => {
      const picture = await createImageBitmap(await item!.getType("image/png"));
      document.documentElement.dataset.taken = `${picture.width}x${picture.height}`;
    };
  });
  await inTheHand(page).getByRole("button", { name: word("Показать другому", "Show others") }).click();
  await expect(page.locator("html")).toHaveAttribute("data-taken", "1600x1200");
  await expect(page.getByText(word("Чата и даты на ней нет", "There is no chat and no date on it"))).toBeVisible();
  // It is still in the hand, and still turned over.
  await expect(thing(page)).toHaveAccessibleName(onTheBack());
});

test("nothing flies for whoever wants no motion", async ({ page, core, viewport }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  has(core, some(), { chronicleSeen: [] });
  await page.goto(`${core.url}/chronicle`);
  if (isWide(viewport?.width)) {
    await flat(page, "bun").hover();
    await expect(flat(page, "bun")).not.toHaveAttribute("data-near", "");
  }
  await card(page, bun()).click();
  await thing(page).press("ArrowRight");
  await expect(thing(page)).toHaveAccessibleName(onTheBack());
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("under the mouse a gingerbread turns its face to it, and lies flat again without it", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a finger does not hover");
  has(core, some(), { chronicleSeen: [] });
  await page.goto(`${core.url}/chronicle`);
  const box = (await flat(page, "fish").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.2);
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.25);
  const lean = () => flat(page, "fish").evaluate((one) => [getComputedStyle(one).getPropertyValue("--x"), getComputedStyle(one).getPropertyValue("--y")].map(Number));
  expect((await lean())[0]).toBeCloseTo(0.7, 1);
  expect((await lean())[1]).toBeCloseTo(-0.5, 1);
  await expect.poll(() => flat(page, "fish").locator(".biscuit-tilt").evaluate((one) => getComputedStyle(one).transform)).toContain("matrix3d");
  await page.mouse.move(2, 2);
  await expect.poll(() => flat(page, "fish").locator(".biscuit-tilt").evaluate((one) => getComputedStyle(one).transform)).toBe("none");
});

test("the first time a word says how many there were already", async ({ page, core }) => {
  has(core, some());
  await page.goto(`${core.url}/chronicle`);
  await expect(page.getByText(word("Пока никто не считал, испеклось три", "While nobody counted, three were baked"))).toBeVisible();
  await expect(page.getByText(word("Новое", "New"), { exact: true })).toHaveCount(0);
  await expect.poll(() => core.state.settings.chronicleSeen).toEqual(["bun", "fish", "check"]);
  await page.reload();
  await expect(card(page, bun())).toBeVisible();
  await expect(page.getByText(word("Пока никто не считал", "While nobody counted"))).toHaveCount(0);
});

test("a new one is told of in a chat, once, and never while the person writes", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "nobody stands on the field of a phone: there it is the quiet line of the next test");
  has(core, some(), { chronicleTold: ["fish", "check"], companion: "gorynych" });
  await page.clock.install();
  await page.goto(`${core.url}/chat/safari`);
  const field = page.getByRole("textbox", { name: word("Сообщение", "Message") });
  await field.fill(word("Почему", "Why"));
  await page.clock.runFor(8_000);
  const row = page.getByRole("region", { name: word("Летопись", "The Chronicle") });
  await expect(row).toBeHidden();
  await field.fill("");
  await expect(row).toContainText(word("Испеклось: Колобок", "Baked: The runaway bun"));
  await expect(row).toContainText(word("К прянику прилагается значок «Колобок».", "An icon comes with it: On the run."));
  await row.getByRole("button", { name: word("Потом", "Later") }).click();
  await expect(row).toBeHidden();
  await expect.poll(() => core.state.settings.chronicleTold).toEqual(["fish", "check", "bun", "things"]);
  await page.reload();
  await page.clock.runFor(8_000);
  await expect(field).toBeVisible();
  await expect(row).toBeHidden();
});

test("without a companion it is a quiet line, and it leads to the thing", async ({ page, core }) => {
  has(core, some(), { chronicleTold: ["fish", "check"] });
  await page.clock.install();
  await page.goto(`${core.url}/chat/safari`);
  const field = page.getByRole("textbox", { name: word("Сообщение", "Message") });
  await field.fill(word("Почему", "Why"));
  await page.clock.runFor(8_000);
  const line = page.getByRole("status").filter({ hasText: word("Испеклось: Колобок.", "Baked: The runaway bun.") });
  await expect(line).toBeHidden();
  await field.fill("");
  await expect(line).toBeVisible();
  // As small as a letter it only lies there: under the pointer it once had a square of light around it.
  await line.locator("[data-biscuit]").hover();
  await expect(line.locator(".biscuit-light")).toHaveCount(0);
  await line.getByRole("link").click();
  await expect(inTheHand(page)).toBeVisible();
});

test("whoever has looked on another device is not told once more", async ({ page, core }) => {
  has(core, some(), { chronicleTold: ["fish", "check"], companion: "gorynych" });
  await page.clock.install();
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("textbox", { name: word("Сообщение", "Message") })).toBeVisible();
  await page.clock.runFor(6_000);
  const news = page.getByText(word("Испеклось: Колобок", "Baked: The runaway bun"));
  await expect(news).toBeVisible();
  core.putSettings({ chronicleTold: ["fish", "check", "bun", "things"] });
  await page.clock.runFor(1_000);
  await expect(news).toBeHidden();
});

test("what has come with a deed is put on right there, and taken off again", async ({ page, core }) => {
  has(core, some(), { palette: "sand" });
  await page.goto(`${core.url}/chronicle?open=deed&for=fish`);
  const window = inTheHand(page, "Золотая рыбка", "The golden fish");
  await expect(window).toContainText(word("Тема к этому прянику", "The theme that comes with it"));
  await window.getByRole("button", { name: word("Надеть: Разбитое корыто", "Wear it: Square one") }).click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "trough");
  await window.getByRole("button", { name: word("Снять: Разбитое корыто", "Take it off: Square one") }).click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "sand");
});

test("whoever had gingerbreads before anything came with them hears of it once", async ({ page, core }) => {
  has(core, some(), { chronicleTold: ["fish", "check", "bun"], companion: "gorynych" });
  await page.goto(`${core.url}/chat/safari`);
  const words = page.getByText(word("В гардероб пришли 3 вещи", "3 things have come into the wardrobe"));
  await expect(words).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: word("Посмотреть", "Have a look") }).click();
  await expect(page).toHaveURL(/\/settings\/wardrobe$/);
  await expect.poll(() => core.state.settings.chronicleTold).toEqual(["fish", "check", "bun", "things"]);
  await page.goto(`${core.url}/chat/safari`);
  await page.waitForTimeout(6000);
  await expect(words).toHaveCount(0);
});

test("whoever wants no chronicle has none, and gets all of it back", async ({ page, core }) => {
  has(core, some(), { chronicleTold: [], chronicleSeen: [] });
  await page.goto(`${core.url}/chronicle`);
  await page.getByRole("button", { name: word("Без летописи", "No chronicle") }).click();
  await expect(page.getByRole("heading", { name: word("Летописи нет", "There is no chronicle") })).toBeVisible();
  await expect.poll(() => core.state.settings.chronicle).toBe("off");
  await page.getByRole("button", { name: word("Вернуть летопись", "Bring the chronicle back") }).click();
  await expect(card(page, bun())).toBeVisible();
});

test("a chronicle that does not open says so and tries again", async ({ page, core }) => {
  has(core, some(), { chronicleSeen: [] });
  core.failures.push({ request: "GET /api/chronicle", how: "refuse", problem: word("База занята.", "The database is busy.") });
  await page.goto(`${core.url}/chronicle`);
  await expect(page.getByRole("alert")).toContainText(word("База занята.", "The database is busy."));
  await page.getByRole("button", { name: word("Повторить", "Try again") }).click();
  await expect(card(page, bun())).toBeVisible();
});
