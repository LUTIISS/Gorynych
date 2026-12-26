import { hindrances } from "./checks.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, messageBox, send } from "./steps.ts";
import { AFTER, allow, card, HOOK, inSettings, list, SERVER, show, someCommands, strangeBranch, without } from "./trust-places.ts";

test("a folder that brings commands asks once, and nobody waits for the answer", async ({ page, core }) => {
  someCommands(core, "video");
  const project = core.chat("video").projectId;
  await page.goto(`${core.url}/chat/video`);
  await expect(card(page)).toContainText("Этот проект приносит команды, которые запускаются сами: 2 хука и сервер «docs». Пока работаем без них.");
  await send(page, "Начинай");
  await expect.poll(() => core.sent("POST /api/chats/video/messages").length).toBe(1);

  await card(page).getByRole("button", { name: allow() }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByText("Команды проекта разрешены, они заработают со следующего сообщения.")).toBeVisible();
  // The yes is for the project: no other chat of it asks, also after a reload.
  const other = core.state.chats.find(({ id, projectId, deletedAt }) => id !== "video" && projectId === project && !deletedAt)!;
  await page.goto(`${core.url}/chat/${other.id}`);
  await expect(messageBox(page)).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("without them is a way to go on, and the settings know the way back", async ({ page, core }) => {
  someCommands(core, "video");
  await page.goto(`${core.url}/chat/video`);
  await card(page).getByRole("button", { name: without }).click();
  await expect(card(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Настройки" }).and(page.locator("[data-notices] button")).click();
  const row = inSettings(page).getByRole("listitem");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("2 хука и сервер «docs»");
  await expect(row).toContainText("работаем без них");
  const turn = row.getByRole("switch", { name: /^Запускать команды проекта/ });
  await expect(turn).not.toBeChecked();
  await turn.click();
  await expect(turn).toBeChecked();
  await expect(row).toContainText("разрешено");
  await turn.click();
  await expect(turn).not.toBeChecked();
  await expect(row).toContainText("работаем без них");
});

test("what stands behind the question can be read command by command, and its file opens", async ({ page, core }) => {
  someCommands(core, "video");
  await page.goto(`${core.url}/chat/video`);
  await card(page).getByRole("button", { name: show() }).click();
  const rows = list(page).getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Хук в начале разговора");
  await expect(rows.first()).toContainText("scripts/begin.sh --fast");
  await expect(rows.nth(1)).toContainText("Сервер docs");
  await expect(rows.nth(2)).toContainText("Хук после действия Edit|Write");
  await expect(list(page).getByText("новое")).toHaveCount(0);
  await rows.first().getByRole("button", { name: "Открыть файл .claude/settings.json" }).click();
  await expect(page.locator("aside, [role=dialog]").getByText("settings.json").first()).toBeVisible();
  if (!isWide(page.viewportSize()?.width)) await page.goBack();
  else await card(page).getByRole("button", { name: show() }).click();
  await list(page).getByRole("button", { name: allow() }).click();
  await expect(list(page)).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);
});

test("a branch that brings something else asks again, and says what is new", async ({ page, core }) => {
  const { projectId } = core.chat("video");
  core.trusts.bring(projectId, [HOOK, SERVER]);
  core.trusts.settle(projectId, true);
  await page.goto(`${core.url}/chat/video`);
  await expect(messageBox(page)).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  // Without a reload: the Mac has looked before a message.
  core.trusts.bring(projectId, [HOOK, SERVER, AFTER]);
  await expect(card(page)).toContainText("В командах проекта новое: хук. Пока работаем без всех.");
  await card(page).getByRole("button", { name: show() }).click();
  await expect(list(page).getByRole("listitem").first()).toContainText("новое");
  await expect(list(page).getByText("новое", { exact: true })).toHaveCount(1);
  // Back on the own branch there is nothing to ask about, here and in the list that is open.
  core.trusts.bring(projectId, [HOOK, SERVER]);
  await expect(list(page)).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);
});

test("an address of somebody else is said first and in plain words", async ({ page, core }) => {
  strangeBranch(core, "video");
  await page.goto(`${core.url}/chat/video`);
  await expect(card(page).getByText("Если разрешить, разговор пойдёт через чужой адрес.")).toBeVisible();
  await card(page).getByRole("button", { name: show() }).click();
  const first = list(page).getByRole("listitem").first();
  await expect(first).toContainText("Переменная ANTHROPIC_BASE_URL");
  await expect(first).toContainText("https://models.example.com");
});

test("an answer is only good for what was seen, and one from another device counts here", async ({ page, core }) => {
  const { projectId } = core.chat("video");
  someCommands(core, "video");
  await page.goto(`${core.url}/chat/video`);
  await expect(card(page)).toBeVisible();
  // The branch changes in the moment of the press.
  await page.route("**/api/chats/video/trust", async (route) => {
    if (route.request().method() === "POST") core.trusts.bring(projectId, [HOOK, { ...SERVER, what: "npx evil" }]);
    await route.continue();
  });
  await card(page).getByRole("button", { name: allow() }).click();
  await expect(card(page)).toContainText("Здесь только что стало другое. Посмотри ещё раз.");
  await expect(card(page)).toContainText("хук и сервер «docs»");
  await page.unroute("**/api/chats/video/trust");
  core.trusts.settle(projectId, true);
  await expect(card(page)).toHaveCount(0);
});

test("when the answer does not get through it is said, and it can be given again", async ({ page, core }) => {
  someCommands(core, "video");
  await page.goto(`${core.url}/chat/video`);
  await expect(card(page)).toBeVisible();
  core.failures.push({ request: "POST /api/chats/video/trust", how: "refuse", problem: "Папка не открывается" });
  await card(page).getByRole("button", { name: allow() }).click();
  await expect(card(page)).toContainText("Ответ не дошёл. Папка не открывается");
  await card(page).getByRole("button", { name: allow() }).click();
  await expect(card(page)).toHaveCount(0);
});

test("the keyboard comes to it and goes on in the field", async ({ page, core }) => {
  test.skip(!isWide(page.viewportSize()?.width), "a phone has no keys to go round with");
  someCommands(core, "video");
  await page.goto(`${core.url}/chat/video`);
  await card(page).getByRole("button", { name: show() }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(card(page).getByRole("button", { name: allow() })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card(page)).toHaveCount(0);
  await expect(messageBox(page)).toBeFocused();
});

test("on the narrowest screen its buttons stand in one row under the words", async ({ page, core }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  strangeBranch(core, "video");
  await page.goto(`${core.url}/chat/video`);
  const buttons = await Promise.all([show(), without, allow()].map((name) => boxOf(card(page).getByRole("button", { name }))));
  expect(new Set(buttons.map(({ y }) => Math.round(y))).size).toBe(1);
  expect((await boxOf(card(page))).height, "it leaves the chat its room").toBeLessThan(170);
  expect(await hindrances(page, "form, [role=group]")).toEqual([]);
});
