import type { Page } from "@playwright/test";
import { expect, isWide, test } from "./setup.ts";
import { commandKey, messageBox } from "./steps.ts";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

test.beforeEach(({ viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has no keys");
});

test("the keys lead from chat to chat, first to those that wait", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const command = await commandKey(page);
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press(`${command}+Alt+ArrowDown`);
  await expect(heading(page)).toHaveText(/Загрузка видео/);
  await page.keyboard.press(`${command}+Alt+ArrowDown`);
  await expect(heading(page)).toHaveText(/Уведомление после/);
  await expect.poll(() => core.chat("toast").unread).toBe(false);
  await page.keyboard.press(`${command}+Alt+ArrowUp`);
  await expect(heading(page)).toHaveText(/Загрузка видео/);

  await page.keyboard.press(`${command}+j`);
  await expect(heading(page)).toHaveText(/Порядок лимитов/);
  await expect(page.getByRole("region", { name: "Codex просит разрешения Команда" })).toBeFocused();
  // Nobody else waits, but there is something the person has not seen. What was opened above has been read.
  await page.keyboard.press(`${command}+j`);
  await expect(heading(page)).toHaveText(/Тексты для трёх/);
  await expect.poll(() => core.chat("cases").unread).toBe(false);
  await page.getByRole("complementary").getByRole("link", { name: /Порядок лимитов/ }).click();
  await page.getByRole("button", { name: "Разрешить" }).click();
  await expect.poll(() => core.member(core.actor("order", 1).id).state).toBe("working");
  // The page hears of it a moment later: first that the question is answered, then that nobody waits there any more.
  await expect(page.getByRole("region", { name: "Codex просит разрешения Команда" })).toHaveCount(0);
  await expect(page.getByRole("complementary").getByRole("link", { name: /Порядок лимитов.*работает/ })).toBeVisible();
  await page.keyboard.press(`${command}+j`);
  await expect(page.getByText("Больше никто не ждёт.")).toBeVisible();
});

test("after a press in the list the arrows alone lead through the chats, and Option takes them there from the field", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  await expect(messageBox(page)).toBeFocused();
  // Before anybody has touched the list an arrow does not leave the chat.
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(150);
  await expect(heading(page)).toHaveText(/Загрузка видео/);
  await page.keyboard.press("Escape");
  await page.getByRole("complementary").getByRole("link", { name: /Подложка вкладки/ }).click();
  await expect(heading(page)).toHaveText(/Подложка вкладки/);
  await page.keyboard.press("ArrowDown");
  await expect(heading(page)).toHaveText(/Загрузка видео/);
  await page.keyboard.press("ArrowDown");
  await expect(heading(page)).toHaveText(/Уведомление после/);
  await page.keyboard.press("ArrowUp");
  await expect(heading(page)).toHaveText(/Загрузка видео/);

  // Whoever writes has the arrows for the words, and with Option as well.
  await messageBox(page).fill("Раз\nдва");
  for (const keys of ["ArrowUp", "Alt+ArrowUp"]) await page.keyboard.press(keys);
  await page.waitForTimeout(150);
  await expect(heading(page)).toHaveText(/Загрузка видео/);
  await messageBox(page).fill("");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(heading(page)).toHaveText(/Подложка вкладки/);
  // At the first one the list has its end.
  await page.keyboard.press("Alt+ArrowUp");
  await expect(heading(page)).toHaveText(/Порядок лимитов/);
  await page.keyboard.press("Alt+ArrowUp");
  await page.waitForTimeout(150);
  await expect(heading(page)).toHaveText(/Порядок лимитов/);
});

test("whoever waits is answered with the keys, one after the other, and then one writes on", async ({ page, core }) => {
  // Both wait in one chat, Codex for longer.
  core.actor("order", 0).ask({ tool: "Команда", title: "pnpm add sharp", detail: "pnpm add sharp" });
  await page.goto(`${core.url}/chat/safari`);
  // Before that the page does not know yet that anybody waits.
  await expect(heading(page)).toHaveText(/Подложка вкладки/);
  const command = await commandKey(page);
  const card = (name: string) => page.getByRole("region", { name: `${name} просит разрешения Команда` });
  await page.keyboard.press(`${command}+j`);
  await expect(heading(page)).toHaveText(/Порядок лимитов/);
  const [first, second] = [card("Codex"), card("Claude")];
  await expect(first).toBeFocused();
  await page.keyboard.press(`${command}+j`);
  await expect(second).toBeFocused();
  await expect(second).toBeInViewport();
  await expect(second.getByText(/^(⌘|Ctrl\+)Enter$/)).toBeVisible();

  // Enter alone is no yes.
  await page.keyboard.press("Enter");
  await page.waitForTimeout(150);
  expect(core.sent("POST /api/asks/")).toHaveLength(0);
  await second.getByRole("button", { name: "Добавить пояснение" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ok");
  await page.keyboard.press("Enter");
  expect(core.sent("POST /api/asks/")).toHaveLength(0);
  await page.keyboard.press(`${command}+Enter`);
  await expect.poll(() => core.sent("POST /api/asks/").map(({ body }) => body)).toEqual([{ allow: true, note: "Ok" }]);
  // On to the one that is left, and then to the field.
  await expect(first).toBeFocused();
  await page.keyboard.press(`${command}+Enter`);
  await expect(first).toHaveCount(0);
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press(`${command}+Enter`);
  expect(core.sent("POST /api/asks/")).toHaveLength(2);
});

test("the keys hide the sidebar, stop the answers and put a chat away", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const command = await commandKey(page);
  const limits = page.getByRole("region", { name: "Лимиты подписок" });
  await expect(limits).toBeVisible();
  await page.keyboard.press(`${command}+b`);
  await expect(limits).toHaveCount(0);
  await page.keyboard.press(`${command}+b`);
  await expect(limits).toBeVisible();

  await page.keyboard.press(`${command}+.`);
  await expect(page.getByText("Остановлено")).toBeVisible();
  await expect(page.getByRole("button", { name: "Остановить: Claude" })).toHaveCount(0);
  expect(core.sent("/stop")).toHaveLength(1);
  // Nobody is at work any more, so there is nobody to stop.
  await page.keyboard.press(`${command}+.`);
  await page.keyboard.press(`${command}+e`);
  await expect(page.getByText("«Загрузка видео обрывается на 90%» в архиве")).toBeVisible();
  expect(core.chat("video").archived).toBe(true);
  expect(core.sent("/stop")).toHaveLength(1);

  // The next chat is in front. A dialog is open there, and what is under it stays as it is.
  await expect(heading(page)).toHaveText(/Уведомление после/);
  await page.getByRole("button", { name: "Участники и настройки" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press(`${command}+e`);
  await page.waitForTimeout(200);
  expect(core.state.chats.filter(({ archived }) => archived).map(({ id }) => id)).toEqual(["video", "old"]);
});

test("in a narrow window the keys let the sidebar slide over the chat and away again", async ({ page, core }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto(`${core.url}/chat/safari`);
  const command = await commandKey(page);
  const drawer = page.getByRole("dialog", { name: "Разделы" });
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press(`${command}+b`);
  await expect(drawer).toBeVisible();
  await page.keyboard.press(`${command}+b`);
  await expect(drawer).toHaveCount(0);
  await expect(messageBox(page)).toBeFocused();

  // From there the keys lead on, and it goes by itself.
  await page.keyboard.press(`${command}+b`);
  await expect(drawer).toBeVisible();
  await page.keyboard.press(`${command}+j`);
  await expect(heading(page)).toHaveText(/Порядок лимитов/);
  await expect(drawer).toHaveCount(0);
});

test("the mode has keys of its own when the person wants others", async ({ page, core }) => {
  core.state.settings = { keys: { mode: "mod+shift+KeyM" } };
  await page.goto(`${core.url}/chat/safari`);
  const command = await commandKey(page);
  const mode = page.getByRole("button", { name: /^Режим/ });
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press(`${command}+Shift+m`);
  await expect(mode).toHaveAccessibleName("Режим: Спрашивает");
  // The old keys are what they are everywhere: the way back through the page.
  await page.keyboard.press("Shift+Tab");
  await expect(messageBox(page)).not.toBeFocused();
  await expect(mode).toHaveAccessibleName("Режим: Спрашивает");
  await mode.click();
  await expect(page.getByText(/^Клавиши (⇧⌘M|Ctrl\+Shift\+M) меняют режим/)).toBeVisible();
});

test("the search finds what can be done by its name, with its keys, and does it", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  const command = await commandKey(page);
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press(`${command}+k`);
  const search = page.getByRole("dialog", { name: "Поиск" });
  const actions = search.getByRole("group", { name: "Действия" }).getByRole("option");
  await page.keyboard.type("архив");
  await expect(actions).toHaveText([/^Чат в архив(⌘E|Ctrl\+E)$/, "Архив"]);
  await page.keyboard.press("Enter");
  await expect(search).toHaveCount(0);
  await expect.poll(() => core.chat("safari").archived).toBe(true);
  await expect(page).toHaveURL(`${core.url}/chat/video`);

  core.actor("video").finish();
  await expect(page.getByRole("button", { name: "Остановить: Claude" })).toHaveCount(0);
  await page.keyboard.press(`${command}+k`);
  // Nobody works here any more, so there is nothing to stop. Where agents stop by themselves is a setting.
  await page.keyboard.type("остановить");
  await expect(search.getByRole("group", { name: "Настройки" })).toBeVisible();
  await expect(actions).toHaveCount(0);
  await search.getByRole("combobox").fill("настр");
  await expect(actions).toHaveText(["Настройки"]);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${core.url}/settings`);
  await page.goBack();
  await expect(page).toHaveURL(`${core.url}/chat/video`);
});
