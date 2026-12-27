import type { Page } from "@playwright/test";
import { crew } from "../mock/world.ts";
import { expect, test } from "./setup.ts";
import { boxOf, lanes, messageBox, messages, nextWords as row, reply as bubble, send, thread } from "./steps.ts";

/** The words on them. */
const words = (page: Page) => row(page).locator("[data-bubble]");

test("what could be said next stands over the empty field, and goes with the first letter without moving anything", async ({
  page,
  core,
}) => {
  core.setMember(core.actor("safari", 0).id, { suggestion: "Закоммить эту правку" });
  await page.goto(`${core.url}/chat/safari`);
  await expect(words(page)).toHaveText(["Закоммить эту правку", "Продолжай", "Что осталось?"]);
  const last = lanes(page, "Codex").last();
  // It lies in the empty space after the end, over nothing that is to be read.
  const [chat, above] = [await boxOf(last), await boxOf(row(page))];
  expect(above.y).toBeGreaterThanOrEqual(chat.y + chat.height);
  await messageBox(page).click();
  await page.keyboard.type("п");
  await expect(row(page)).toHaveCount(0);
  expect(await boxOf(last)).toEqual(chat);

  // Whoever wants to change the words first finds that in the menu.
  await messageBox(page).fill("");
  await bubble(page, "Закоммить эту правку").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Изменить перед отправкой" }).click();
  await expect(messageBox(page)).toHaveValue("Закоммить эту правку");
  await expect(messageBox(page)).toBeFocused();
  expect(core.sent("/messages")).toHaveLength(0);
});

test("what cannot be undone goes into the field first, and says so before it is pressed", async ({ page, core }) => {
  core.state.settings = { bubbles: ["Запушь и влей", "Продолжай"] };
  await page.goto(`${core.url}/chat/safari`);
  await expect(bubble(page, "Запушь и влей")).toHaveAccessibleDescription(/не отменить/);
  await expect(bubble(page, "Продолжай")).toHaveAccessibleDescription("Отправится сразу");
  await bubble(page, "Запушь и влей").click();
  await expect(messageBox(page)).toHaveValue("Запушь и влей");
  expect(core.sent("/messages")).toHaveLength(0);
});

test("a word about somebody who cannot answer is not covered by what is offered", async ({ page, core }) => {
  core.state.accounts.find(({ id }) => id === "codex/own")!.status = "signed_out";
  await page.goto(`${core.url}/chat/safari`);
  const [note, offered] = [await boxOf(page.getByText("Codex: вход закончился")), await boxOf(row(page))];
  expect(offered.y + offered.height).toBeLessThanOrEqual(note.y);
  await expect(page.getByRole("main").getByRole("button", { name: "Войти" })).toBeInViewport({ ratio: 1 });
});

test("one press sends a bubble, and nothing is offered while somebody works", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await bubble(page, "Что осталось?").click();
  await expect(messages(page).last()).toContainText("Что осталось?");
  await expect(lanes(page, "Codex").last()).toContainText("Думает");
  await expect(row(page)).toHaveCount(0);
  core.actor("safari", 0).finish();
  await page.waitForTimeout(200);
  await expect(row(page)).toHaveCount(0);
  core.actor("safari", 1).finish();
  await expect(row(page)).toBeVisible();
  // Even a little further up it would lie over what is being read.
  await thread(page).evaluate((view) => view.scrollBy(0, -40));
  await expect(row(page)).toHaveCount(0);
  await thread(page).evaluate((view) => view.scrollTo(0, view.scrollHeight));
  await expect(row(page)).toBeVisible();
});

test("after files were changed another one is asked to look, and only that one hears it", async ({ page, core }) => {
  const { id, members } = crew(core);
  core.chat(id).check = undefined;
  core.state.settings = { bubbles: ["Дальше"] };
  await page.goto(`${core.url}/chat/${id}`);
  await expect(words(page)).toHaveText(["Дальше", "Пусть Codex проверит", "Проверь себя", "Прогони тесты"]);
  // Put into the field, it shows for whom it is.
  await bubble(page, "Пусть Codex проверит").click({ modifiers: ["Alt"] });
  await expect(messageBox(page)).toHaveValue("Проверь, что сделал Claude.");
  await expect(messageBox(page)).toHaveAttribute("placeholder", "Сообщение для Codex");
  await messageBox(page).fill("");
  await bubble(page, "Пусть Codex проверит").click();
  await send(page, "И ещё одно");
  const [claude, codex] = members;
  await expect
    .poll(() => core.sent("/messages").map(({ body }) => (body as { to: string[] }).to))
    .toEqual([[codex!.id], [claude!.id, codex!.id]]);
});

test("the keyboard reaches the bubbles with an arrow, and a letter always goes into the field", async ({
  page,
  core,
  isMobile,
}) => {
  test.skip(isMobile, "a phone has no arrows");
  await page.goto(`${core.url}/chat/safari`);
  await expect(messageBox(page)).toBeFocused();
  // Tab passes them by.
  await page.keyboard.press("Tab");
  await expect(row(page).locator(":focus")).toHaveCount(0);
  await messageBox(page).click();
  await page.keyboard.press("ArrowUp");
  await expect(bubble(page, "Продолжай")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(bubble(page, "Что осталось?")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(messageBox(page)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  // In Latin letters: for others the pretended keyboard has no keys.
  await page.keyboard.type("no");
  await expect(messageBox(page)).toBeFocused();
  await expect(messageBox(page)).toHaveValue("no");
  await messageBox(page).fill("");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(messages(page).last()).toContainText("Продолжай");
  await expect(messageBox(page)).toHaveValue("");
});

test("the own set is added to, changed, put in order and emptied, and Claude can be told to propose nothing", async ({
  page,
  core,
}) => {
  await page.goto(`${core.url}/settings/replies`);
  const own = page.getByRole("list", { name: "Твои быстрые ответы" });
  const saved = () => core.state.settings.bubbles;
  await expect(own.getByRole("textbox")).toHaveCount(2);
  await page.getByRole("textbox", { name: "Новый быстрый ответ" }).fill("Коротко, без кода");
  await page.keyboard.press("Enter");
  await expect.poll(saved).toEqual(["Продолжай", "Что осталось?", "Коротко, без кода"]);
  await own.getByRole("button", { name: "Выше: Коротко, без кода" }).click();
  await expect.poll(saved).toEqual(["Продолжай", "Коротко, без кода", "Что осталось?"]);
  // The hand stays on the same phrase, and the next press moves it on.
  await expect(own.getByRole("button", { name: "Выше: Коротко, без кода" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(saved).toEqual(["Коротко, без кода", "Продолжай", "Что осталось?"]);
  await own.getByRole("textbox", { name: "Быстрый ответ 2" }).fill("Продолжай, пока не закончишь");
  await page.keyboard.press("Enter");
  await expect.poll(saved).toEqual(["Коротко, без кода", "Продолжай, пока не закончишь", "Что осталось?"]);
  for (const phrase of ["Что осталось?", "Коротко, без кода", "Продолжай, пока не закончишь"]) {
    await own.getByRole("button", { name: `Убрать: ${phrase}` }).click();
  }
  await expect.poll(saved).toEqual([]);
  await expect(page.getByText("Своих нет.")).toBeVisible();

  const suggests = page.getByRole("switch", { name: /^Предлагать, что сказать дальше/ });
  await expect(suggests).toBeChecked();
  await suggests.click();
  await expect.poll(() => core.state.settings).toEqual({ bubbles: [], suggest: false });
  core.setMember(core.actor("safari", 0).id, { suggestion: "Закоммить эту правку" });
  await page.goto(`${core.url}/chat/safari`);
  await expect(messageBox(page)).toBeVisible();
  await expect(row(page)).toHaveCount(0);
});
