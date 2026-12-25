import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { arrived, attach, chosen, paper } from "./file-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { lanes, messageBox, messages, send, sendButton } from "./steps.ts";

const chip = (page: Page, name: string) =>
  page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name, exact: true });
/** Over the field, when there is a second one. */
const other = (page: Page) => page.getByRole("group", { name: word(/^Ещё черновик/, /^Another draft/) });
const task = "Полчаса я собирал это зада";

test("a reload in the middle of a word costs nothing: words, files and whom it is for are as they were", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await attach(page, paper("сетка.txt"));
  await arrived(page);
  await chip(page, "Claude").click();
  await messageBox(page).click();
  await messageBox(page).pressSequentially(task);
  await page.reload();
  await expect(messageBox(page)).toHaveValue(task);
  await expect(chosen(page)).toHaveText(/сетка\.txt/);
  await expect(chip(page, "Claude")).toHaveAttribute("aria-pressed", "false");

  await sendButton(page).click();
  await expect(messages(page).last()).toContainText(task);
  await expect(messages(page).last()).toContainText("сетка.txt");
  await expect.poll(() => core.state.begun).toEqual([]);
  await page.reload();
  await expect(messages(page).last()).toContainText(task);
  await expect(messageBox(page)).toHaveValue("");
});

test("a page that is closed in the middle of a word leaves it to the next one", async ({ page, core, context }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill(task);
  await page.close();
  const next = await context.newPage();
  await next.goto(`${core.url}/chat/safari`);
  await expect(messageBox(next)).toHaveValue(task);
});

test("without a way to the Mac the words outlive a reload as well, and reach it as soon as they can", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.failures.push({ request: "/api/begun/", how: "drop", times: Number.POSITIVE_INFINITY });
  await messageBox(page).fill(task);
  await page.reload();
  await expect(messageBox(page)).toHaveValue(task);
  expect(core.state.begun).toEqual([]);
  core.failures.length = 0;
  await expect.poll(() => core.state.begun.map(({ words }) => words), { timeout: 10_000 }).toEqual([task]);
  // Nobody finds them in the history of the tab afterwards.
  expect(await page.evaluate(() => JSON.stringify(window.history.state ?? null))).not.toContain("собирал");
});

test("begun on one device it stands in the field of the other, and is gone from both when it is sent", async ({ page, core, context }) => {
  await page.goto(`${core.url}/chat/safari`);
  const mac = await context.newPage();
  await mac.goto(`${core.url}/chat/safari`);
  await expect(messageBox(mac)).toHaveValue("");
  await messageBox(page).fill("Начато на телефоне");
  await expect(messageBox(mac)).toHaveValue("Начато на телефоне");
  await messageBox(mac).fill("Начато на телефоне, дописано на Mac");
  await expect(messageBox(page)).toHaveValue("Начато на телефоне, дописано на Mac");
  await sendButton(mac).click();
  await expect(messageBox(page)).toHaveValue("");
  await expect(messages(page).last()).toContainText("дописано на Mac");
  await expect(other(page)).toHaveCount(0);
});

test("whoever writes keeps what they see, and of two at the same moment neither loses a word", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Начало");
  await expect.poll(() => core.state.begun[0]?.words).toBe("Начало");
  const { id } = core.state.begun[0]!;
  // The iPhone goes on with it, and here somebody is writing in that very moment.
  await messageBox(page).fill("Начало, дальше на Mac");
  core.unsent.write({ id, chatId: "safari", words: "Начало, дальше с телефона" });
  await expect(other(page)).toContainText("Ещё черновик, iPhone: Начало, дальше с телефона");
  await expect(messageBox(page)).toHaveValue("Начало, дальше на Mac");

  await other(page).getByRole("button", { name: "Взять" }).click();
  await expect(messageBox(page)).toHaveValue("Начало, дальше с телефона");
  await expect(other(page)).toContainText("Начало, дальше на Mac");
  await page.reload();
  await expect(other(page)).toBeVisible();
  expect(core.state.begun).toHaveLength(2);
  const words = await messageBox(page).inputValue();
  await other(page).getByRole("button", { name: /^Убрать черновик/ }).click();
  await expect(other(page)).toHaveCount(0);
  await expect(messageBox(page)).toHaveValue(words);
  await expect.poll(() => core.state.begun.map((one) => one.words)).toEqual([words]);
});

test("what was just sent is never shown as another draft, however slow the Mac is", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Уже ушло");
  await expect.poll(() => core.state.begun[0]?.words).toBe("Уже ушло");
  await page.evaluate((words) => {
    const seen = window as unknown as { flashed: boolean };
    seen.flashed = false;
    new MutationObserver(() => {
      if (document.body.innerText.includes(words)) seen.flashed = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, "Ещё черновик");
  const answer = core.hold("/messages");
  await sendButton(page).click();
  await page.waitForTimeout(400);
  answer();
  await expect(lanes(page, "Claude").last()).toContainText("Думает");
  await expect.poll(() => core.state.begun).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { flashed: boolean }).flashed)).toBe(false);
});

test("the form of a new chat comes back with everything that was chosen in it", async ({ page, core, context }) => {
  await page.goto(`${core.url}/new?project=studio-site`);
  const mode = (of: Page) => of.getByRole("button", { name: /^Режим/ });
  await mode(page).click();
  await page.getByRole("menuitemradio", { name: "Только план" }).click();
  const field = page.locator("textarea[name=message]");
  await field.fill("Собери главную");
  await page.reload();
  for (const one of [page, await context.newPage()]) {
    await one.goto(`${core.url}/new`);
    await expect(one.locator("textarea[name=message]")).toHaveValue("Собери главную");
    await expect(one.getByRole("combobox", { name: "Проект" })).toHaveText("studio-site");
    await expect(mode(one)).toHaveAccessibleName("Режим: Только план");
  }
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(messages(page).last()).toContainText("Собери главную");
  await expect.poll(() => core.state.begun).toEqual([]);
  await page.goto(`${core.url}/new`);
  await expect(page.locator("textarea[name=message]")).toHaveValue("");
});

test("the list says quietly where something was begun, and not of the chat one is in", async ({ page, core, viewport }) => {
  core.unsent.write({ chatId: "toast", words: "Покажи дольше" });
  core.unsent.write({ chatId: "order", words: "Так и сделай" });
  core.unsent.write({ words: "Новая задача" });
  await page.goto(`${core.url}/chats`);
  const row = page.getByRole("main").getByRole("link", { name: /Уведомление после копирования/ });
  await expect(row).toContainText("Черновик: Покажи дольше");
  // Who waits comes first, and then there is a pencil beside the name.
  const waiting = page.getByRole("main").getByRole("link", { name: /Порядок лимитов/ });
  await expect(waiting).toContainText("Codex ждёт ответа");
  await expect(waiting.locator("[data-begun]")).toHaveAttribute("title", "Черновик: Так и сделай");
  await expect(page.getByRole("link", { name: /^Новый чат.*Есть черновик$/ })).toBeVisible();
  if (!isWide(viewport?.width)) return;
  const inSidebar = page.getByRole("complementary").getByRole("link", { name: /Уведомление после копирования/ });
  await expect(inSidebar.locator("[data-begun]")).toBeVisible();
  await inSidebar.hover();
  await expect(page.getByRole("tooltip")).toContainText("Черновик: Покажи дольше");
  await inSidebar.click();
  await expect(messageBox(page)).toHaveValue("Покажи дольше");
  await expect(inSidebar.locator("[data-begun]")).toHaveCount(0);
});

test("a message that had not left when the page went away is there again, and only a press sends it", async ({ page, core, context }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.failures.push({ request: "/messages", how: "drop", times: Number.POSITIVE_INFINITY });
  await send(page, "Не ушло");
  const message = (of: Page) => messages(of).filter({ hasText: "Не ушло" });
  await expect(message(page)).toContainText("Ждёт связи");
  await page.reload();
  await expect(message(page)).toContainText("Не доставлено. Осталось на устройстве Mac.");
  await expect(messageBox(page)).toHaveValue("");
  core.failures.length = 0;
  await page.waitForTimeout(2500);
  expect(core.events.filter(({ body }) => body.kind === "user" && body.text === "Не ушло")).toHaveLength(0);

  // On every other device as well, and one press there is enough for all of them.
  const other = await context.newPage();
  await other.goto(`${core.url}/chat/safari`);
  await message(other).getByRole("button", { name: "Отправить ещё раз" }).click();
  for (const one of [page, other]) {
    await expect(message(one)).toHaveCount(1);
    await expect(message(one)).not.toContainText("Не доставлено");
    await expect(lanes(one, "Claude").last()).toContainText("Думает");
  }
  const keys = core.sent("/messages").map(({ body }) => body.key);
  expect(new Set(keys).size, "always under the same name").toBe(1);
  expect(core.state.begun).toEqual([]);
});

test("a message that did leave at the last moment is not told as undelivered after the reload", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.failures.push({ request: "/messages", how: "lose", times: Number.POSITIVE_INFINITY });
  await send(page, "Уже там");
  await expect.poll(() => core.events.at(-1)?.body).toMatchObject({ kind: "user", text: "Уже там" });
  await page.reload();
  const message = messages(page).filter({ hasText: "Уже там" });
  await expect(message).toHaveCount(1);
  await page.waitForTimeout(500);
  await expect(message).not.toContainText("Не доставлено");
  await expect(message).toHaveCount(1);
});

test("a file that was still on its way is named, and the message can go without it", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.hold("POST /api/files");
  await attach(page, paper("смета.pdf"));
  await send(page, "Вот смета");
  await expect(messages(page).last()).toContainText("Уйдёт, как только дойдут файлы.");
  await page.reload();
  await expect(messages(page).last()).toContainText("Уйдёт без файла «смета.pdf»: он не успел дойти.");
  await messages(page).last().getByRole("button", { name: "Отправить ещё раз" }).click();
  await expect(messages(page).last()).not.toContainText("Не доставлено");

  // The same beside words that were not sent.
  for (const place of [0, 1]) core.actor("safari", place).finish();
  await attach(page, paper("план.pdf"));
  await page.reload();
  await expect(page.getByText("«план.pdf»: не успел дойти, приложи его ещё раз.")).toBeVisible();
});
