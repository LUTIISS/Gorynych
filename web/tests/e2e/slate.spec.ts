import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect, isWide, test } from "./setup.ts";

// The slate that the companion on the desktop holds out: a page of its own in a small window of the app.

const field = (page: Page) => page.getByRole("textbox", { name: word("Что сделать?", "What should be done?") });
const next = (page: Page) => page.getByRole("textbox", { name: word("Что дальше?", "What next?") });
const rows = (page: Page) => page.getByRole("list", { name: word("Что сейчас в чатах", "What goes on in the chats") }).getByRole("button");
/** What the app was asked for. */
const asked = (core: MockCore) => expect.poll(() => core.wishes);

/** The chat whose choices the slate takes over. */
const last = (core: MockCore) =>
  core.state.chats.filter(({ deletedAt }) => !deletedAt).toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]!;

/** As the app opens it, in a window that is as large as the slate can become. */
async function open(page: Page, core: MockCore, chat?: string) {
  core.app = { atLogin: false, notices: true };
  await page.setViewportSize({ width: 440, height: 560 });
  await page.goto(`${core.url}/slate${chat ? `?chat=${chat}` : ""}`);
}

test.beforeEach(({ viewport }) => {
  test.skip(!isWide(viewport?.width), "only a Mac has a desktop");
});

test("a task goes where the last one went, with one press on Enter, and the slate has done its work", async ({ page, core }) => {
  await open(page, core);
  await expect(field(page)).toBeFocused();
  const before = core.state.chats.map(({ id }) => id);
  const { projectId, members } = last(core);
  await page.keyboard.press("Enter");
  await field(page).fill("Почини порядок лимитов");
  await page.keyboard.press("Enter");
  await expect.poll(() => core.state.chats.length).toBe(before.length + 1);
  const created = core.state.chats.find(({ id }) => !before.includes(id))!;
  await asked(core).toEqual([{ begun: created.id }]);
  expect(created.projectId).toBe(projectId);
  expect(created.members.map(({ accountId }) => accountId)).toEqual(members.map(({ accountId }) => accountId));
  await expect.poll(() => core.events.some(({ chatId, body }) => chatId === created.id && body.kind === "user" && body.text === "Почини порядок лимитов")).toBe(true);
  await expect(field(page), "it is empty for the next one").toHaveValue("");
});

test("what they may do without asking is seen there and can be changed", async ({ page, core }) => {
  core.state.settings = { mode: "full" };
  await open(page, core);
  const mode = page.getByRole("button", { name: word("Режим:", "Mode:") });
  await expect(mode).toHaveAccessibleName(word("Режим: Без вопросов", "Mode: Never asks"));
  // By the keys as in the app, and the one that asks about nothing is never met on the way.
  await field(page).press("Shift+Tab");
  await expect(mode).toHaveAccessibleName(word("Режим: Спрашивает", "Mode: Asks"));
  await expect(field(page)).toBeFocused();
  await mode.click();
  await page.getByRole("menuitemradio", { name: word("Решает сам", "Decide on its own") }).click();
  await expect(page.getByRole("menuitem"), "the boundaries have no page here").toHaveCount(0);
  await field(page).fill("Почини порядок лимитов");
  await page.keyboard.press("Enter");
  await expect.poll(() => core.wishes.length).toBe(1);
  expect([...new Set(core.state.chats.at(-1)!.members.map((member) => member.mode))]).toEqual(["auto"]);
});

test("what was written stays when the Mac says no, and the same task is not begun twice", async ({ page, core }) => {
  await open(page, core);
  const before = core.state.chats.length;
  core.failures.push({ request: "POST /api/chats", how: "refuse", problem: word("Хранилище занято.", "The store is busy.") });
  await field(page).fill("Почини порядок лимитов");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(word("Хранилище занято.", "The store is busy."));
  await expect(field(page)).toHaveValue("Почини порядок лимитов");
  expect(core.wishes).toEqual([]);
  // Now the Mac has begun it, and only its answer gets lost.
  core.failures.push({ request: "POST /api/chats", how: "lose" });
  const start = page.getByRole("button", { name: word("Начать чат", "Start") });
  await start.click();
  await expect.poll(() => core.state.chats.length).toBe(before + 1);
  await expect(page.getByRole("alert")).not.toHaveText(word("Хранилище занято.", "The store is busy."));
  await start.click();
  await asked(core).toEqual([{ begun: core.state.chats.at(-1)!.id }]);
  expect(core.state.chats.length).toBe(before + 1);
});

test("under the field are those that wait, have ended or are at work, and each leads into its chat", async ({ page, core }) => {
  await open(page, core);
  await expect(rows(page).first()).toBeVisible();
  const titles = await rows(page).locator(".font-medium").allTextContents();
  expect(titles.length).toBeLessThanOrEqual(6);
  const waiting = core.state.chats.filter(({ members }) => members.some(({ state }) => state === "waiting")).map(({ title }) => title);
  expect(waiting).toContain(titles[0]);

  // The arrows lead there from the field and back.
  await field(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(field(page)).toBeFocused();
  await rows(page).first().click();
  await asked(core).toEqual([{ chat: core.state.chats.find(({ title }) => title === titles[0])!.id }]);
});

test("Escape closes it, and so does a press beside it", async ({ page, core }) => {
  await open(page, core);
  await expect(field(page)).toBeFocused();
  await page.mouse.click(6, 6);
  await asked(core).toEqual(["close"]);
  await field(page).focus();
  // A list that is open goes first.
  await page.getByRole("combobox", { name: word("Проект", "Project") }).click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await asked(core).toEqual(["close"]);
  await page.keyboard.press("Escape");
  await asked(core).toEqual(["close", "close"]);
});

test("in a chat that has ended one says what comes next, and what is grave is only put into the field", async ({ page, core }) => {
  await open(page, core, "safari");
  await expect(next(page)).toBeFocused();
  await expect(page.getByRole("button", { name: core.chat("safari").title })).toBeVisible();
  const replies = page.getByRole("group", { name: word("Что сказать дальше", "What to say next") });
  await expect(replies).toBeVisible();
  await next(page).fill("Покажи, что вышло");
  await page.keyboard.press("Enter");
  await expect.poll(() => core.events.findLast(({ chatId, body }) => chatId === "safari" && body.kind === "user")?.body).toMatchObject({ text: "Покажи, что вышло" });
  await asked(core).toEqual([{ begun: "safari" }]);

  // The app opens it once more, now for something new: the page stays, and only what it is about changes.
  await page.evaluate(() => {
    history.replaceState(null, "", "/slate");
    dispatchEvent(new Event("gorynych:opened"));
  });
  await expect(field(page)).toBeFocused();
});

test("words that the Mac does not take stay in the field, and nobody goes away as if they had been said", async ({ page, core }) => {
  await open(page, core, "safari");
  await next(page).fill("Покажи, что вышло");
  core.failures.push({ request: "/messages", how: "refuse", problem: word("На диске не осталось места.", "There is no room on the disk.") });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    word("Не отправлено. На диске не осталось места.", "Not sent. There is no room on the disk."),
  );
  await expect(next(page)).toHaveValue("Покажи, что вышло");
  expect(core.wishes).toEqual([]);
  // The same message once more, with the words as they are now.
  await next(page).fill("Покажи, что вышло на снимках");
  await page.keyboard.press("Enter");
  await asked(core).toEqual([{ begun: "safari" }]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  const said = core.events.filter(({ chatId, body }) => chatId === "safari" && body.kind === "user" && body.text.startsWith("Покажи, что вышло"));
  expect(said.map(({ body }) => body.kind === "user" && body.text)).toEqual(["Покажи, что вышло на снимках"]);
});

test("whoever has no project yet is led into the app", async ({ page, core }) => {
  core.state.projects = [];
  await open(page, core);
  await page.getByRole("button", { name: word("Открыть Горыныча", "Open Gorynych") }).click();
  await asked(core).toEqual(["app"]);
});
