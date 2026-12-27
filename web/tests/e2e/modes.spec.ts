import type { Locator, Page } from "@playwright/test";
import type { Mode } from "../../src/api/types.ts";
import type { MockCore } from "../mock/core.ts";
import { expect, isWide, test } from "./setup.ts";
import { messageBox, messages, send, sendButton, setUp } from "./steps.ts";
import { card } from "./waiting-steps.ts";

const button = (page: Page) => page.getByRole("button", { name: /^Режим/ });
const modes = (core: MockCore, chat: string) => core.chat(chat).members.map(({ mode }) => mode);
const asked = (core: MockCore) => core.sent("PATCH /api/members").map(({ body }) => body as { mode: Mode });
/** What is said aloud when Shift+Tab changes the mode. */
const voice = (page: Page) => page.getByRole("status").filter({ hasText: /^Режим: / });

test("the mode is changed from under the message, for those who are chosen to answer", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(button(page)).toHaveAccessibleName("Режим: Как в программе");
  await button(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveText([
    /^Спрашивать обо всём.+\.$/,
    /^Правит сам, команды спрашивает.+\.$/,
    /^Решает сам.+\.$/,
    /^Только план.+\.$/,
    /^Как настроено в программе.+\.$/,
    // Apart from the others, and never met on the way with Shift+Tab.
    /^Без вопросов.+\.$/,
  ]);
  await expect(page.getByRole("menuitemradio", { checked: true })).toHaveAccessibleName("Как настроено в программе");
  // What that is, nobody has to look up in the programs.
  await expect(page.getByRole("menuitemradio", { checked: true })).toContainText(
    "Сейчас Claude Code спрашивает о правках и командах; Codex работает в папке проекта без вопросов, а о сети и остальном спрашивает. Так настроено в самих программах: ~/.claude/settings.json, ~/.codex/config.toml.",
  );

  // Shown at once, before the Mac has answered.
  const letGo = core.hold("PATCH /api/members");
  await page.getByRole("menuitemradio", { name: "Только план" }).click();
  await expect(button(page)).toHaveAccessibleName("Режим: Только план");
  expect(modes(core, "safari")).toEqual(["program", "program"]);
  letGo();
  await expect.poll(() => modes(core, "safari")).toEqual(["plan", "plan"]);

  // Only Codex is asked now, so only its mode changes.
  const claude = page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name: "Claude" });
  await claude.click();
  await button(page).click();
  await page.getByRole("menuitemradio", { name: "Решает сам" }).click();
  await expect.poll(() => modes(core, "safari")).toEqual(["plan", "auto"]);
  await expect(button(page)).toHaveAccessibleName("Режим: Решает сам");
  await claude.click();
  await expect(button(page)).toHaveAccessibleName("Режимы разные");
  await button(page).click();
  await expect(page.getByRole("menuitemradio", { checked: true })).toHaveCount(0);
  await expect(page.getByText("Выбор ниже поставит один всем.")).toBeVisible();
  await expect(page.getByText(/^Клавиши .+Tab меняют режим по кругу\.$/)).toBeVisible({ visible: !isMobile });
  await page.getByRole("menuitem", { name: "Настроить каждого" }).click();
  await expect(page.getByRole("combobox", { name: "Режим: Codex Основная" })).toHaveText("Решает сам");
  await page.getByRole("combobox", { name: "Режим: Codex Основная" }).click();
  await page.getByRole("option", { name: "Только план" }).click();
  await expect.poll(() => modes(core, "safari")).toEqual(["plan", "plan"]);
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(button(page)).toHaveAccessibleName("Режим: Только план");
});

test("what was asked goes away when the mode answers it, and an approved plan brings back the mode from before", async ({
  page,
  core,
}) => {
  await page.goto(`${core.url}/chat/order`);
  const card = page.getByRole("region", { name: "Codex просит разрешения Команда" });
  await expect(card).toBeVisible();
  await button(page).click();
  await page.getByRole("menuitemradio", { name: "Без вопросов" }).click();
  await expect(card).toHaveCount(0);
  await expect(button(page)).toHaveAccessibleName("Режим: Без вопросов");
  await expect(page.getByText("Разрешено")).toHaveCount(0);
  await expect(page).toHaveTitle(/^Порядок лимитов/);

  await page.goto(`${core.url}/chat/video`);
  for (const [mode, short] of [["Правит сам, команды спрашивает", "Правит сам"], ["Только план", "Только план"]] as const) {
    await button(page).click();
    await page.getByRole("menuitemradio", { name: mode }).click();
    await expect(button(page)).toHaveAccessibleName(`Режим: ${short}`);
  }
  await expect.poll(() => modes(core, "video")).toEqual(["plan"]);
  core.actor("video").ask({ tool: "План", title: "План готов. Выполнять?", detail: "1. Проверить срок" });
  await page.getByRole("button", { name: "Разрешить" }).click();
  await expect(button(page)).toHaveAccessibleName("Режим: Правит сам");
});

test("the mode that asks about nothing is red where it is unusual, and not all day long for whoever has chosen it for every chat", async ({ page, core }) => {
  const isRed = (one: Locator) =>
    one.evaluate((element) => {
      const red = document.createElement("i");
      red.className = "text-danger";
      document.body.append(red);
      const [own, wanted] = [element, red].map((seen) => getComputedStyle(seen).color);
      red.remove();
      return own === wanted;
    });
  core.chat("video").members[0]!.mode = "full";
  await page.goto(`${core.url}/chat/video`);
  await expect(button(page)).toHaveAccessibleName("Режим: Без вопросов");
  expect(await isRed(button(page))).toBe(true);
  core.state.settings = { ...core.state.settings, mode: "full" };
  await page.reload();
  await expect(button(page)).toHaveAccessibleName("Режим: Без вопросов");
  expect(await isRed(button(page))).toBe(false);
  await button(page).click();
  expect(await isRed(page.getByRole("menuitemradio", { name: "Без вопросов" }).getByText("Без вопросов"))).toBe(true);
});

test("a mode the Mac refuses is taken back, and it says whose it was", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(button(page)).toBeVisible();
  core.failures.push({ request: "PATCH /api/members/safari-codex", how: "refuse", problem: "Codex занят." });
  await button(page).click();
  await page.getByRole("menuitemradio", { name: "Решает сам" }).click();
  await expect(page.getByRole("alert")).toContainText("Режим не сменился: Codex. Codex занят.");
  // Claude has taken it, Codex has not.
  await expect(button(page)).toHaveAccessibleName("Режимы разные");
  expect(modes(core, "safari")).toEqual(["auto", "program"]);
});

test("Shift+Tab goes round the modes, and the Mac hears only the one that stays", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has no Shift+Tab");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Не потеряйся");
  for (const name of ["Спрашивает", "Правит сам", "Решает сам", "Только план", "Спрашивает"]) {
    await page.keyboard.press("Shift+Tab");
    await expect(button(page)).toHaveAccessibleName(`Режим: ${name}`);
  }
  await expect(voice(page)).toHaveText("Режим: Спрашивать обо всём");
  await expect(messageBox(page)).toBeFocused();
  await expect.poll(() => modes(core, "safari")).toEqual(["ask", "ask"]);
  await page.waitForTimeout(600);
  // One request for each, and nobody has been free to decide by itself in between.
  expect(asked(core)).toEqual([{ mode: "ask" }, { mode: "ask" }]);

  // Round and back to where it was: there is nothing to tell the Mac.
  for (let press = 0; press < 4; press += 1) await page.keyboard.press("Shift+Tab");
  await expect(button(page)).toHaveAccessibleName("Режим: Спрашивает");
  await page.waitForTimeout(600);
  expect(asked(core)).toHaveLength(2);

  // Nobody is caught in the field.
  await expect(messageBox(page)).toHaveAccessibleDescription(/нажми Escape, потом Shift\+Tab/);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+Tab");
  await expect(messageBox(page)).not.toBeFocused();
  await expect(button(page)).toHaveAccessibleName("Режим: Спрашивает");
  // Back in the field the key means the mode again.
  await messageBox(page).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(button(page)).toHaveAccessibleName("Режим: Правит сам");
  await expect(messageBox(page)).toHaveValue("Не потеряйся");
});

test("a message sent right after a change waits for the new mode, and does not go without it", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await expect(button(page)).toBeVisible();
  /** What was changed. Which files the answers speak of is only a question, and neither a draft nor a sign that somebody is here changes anything. */
  const order = () =>
    core.requests.flatMap(({ method, path }) =>
      method === "GET" || path.endsWith("/papers") || path.startsWith("/api/begun/") || path === "/api/here"
        ? []
        : `${method} ${path.split("/")[2]}`,
    );
  const letGo = core.hold("PATCH /api/members");
  await messageBox(page).fill("Составь план");
  await button(page).click();
  await page.getByRole("menuitemradio", { name: "Только план" }).click();
  await sendButton(page).click();
  await expect(messages(page).last()).toContainText("Составь план");
  await page.waitForTimeout(300);
  expect(order()).toEqual(["PATCH members", "PATCH members"]);
  letGo();
  await expect.poll(order).toEqual(["PATCH members", "PATCH members", "POST chats"]);
  await expect.poll(() => core.member(core.actor("safari", 0).id).state).toBe("working");

  core.failures.push({ request: "PATCH /api/members/safari-codex", how: "refuse", problem: "Codex занят." });
  const letGoAgain = core.hold("PATCH /api/members");
  await button(page).click();
  await page.getByRole("menuitemradio", { name: "Спрашивать обо всём" }).click();
  await send(page, "Теперь делай");
  letGoAgain();
  await expect(card(page)).toContainText("Не отправлено. Режим не сменился.");
  expect(core.sent("POST /api/chats/safari/messages")).toHaveLength(1);
  // What the page shows now is true, so the person may send it as it is.
  await page.getByRole("button", { name: "Отправить ещё раз" }).click();
  await expect.poll(() => core.sent("POST /api/chats/safari/messages").length).toBe(2);
});

test("a mode that has to wait for the next answer says so", async ({ page, core }) => {
  core.setMember(core.actor("safari", 1).id, { state: "working" });
  await page.goto(`${core.url}/chat/safari`);
  await button(page).click();
  await page.getByRole("menuitemradio", { name: "Правит сам" }).click();
  const words = page.getByText("Codex: новые настройки со следующего ответа");
  await expect(words).toBeVisible();
  await page.getByRole("button", { name: "Участники и настройки" }).click();
  await expect(page.getByText("Начнёт действовать со следующего ответа.")).toHaveCount(1);
  await page.getByRole("button", { name: "Закрыть" }).click();
  core.actor("safari", 1).finish();
  await expect(words).toHaveCount(0);
  await expect(button(page)).toHaveAccessibleName("Режим: Правит сам");
});

test("a new chat has the same button, for everybody who is checked", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await button(page).click();
  await page.getByRole("menuitemradio", { name: "Только план" }).click();
  const settings = page.getByRole("combobox", { name: /^Режим: / });
  for (const name of ["Claude Основная", "Codex Основная"]) await setUp(page, name);
  await expect(settings).toHaveText(["Только план", "Только план"]);
  if (!isMobile) {
    await page.getByRole("textbox", { name: "С чего начать" }).focus();
    await page.keyboard.press("Shift+Tab");
    await expect(settings).toHaveText(["Спрашивать обо всём", "Спрашивать обо всём"]);
    await expect(voice(page)).toHaveText("Режим: Спрашивать обо всём");
  }
  // Whoever joins does as the others do.
  await page.getByRole("checkbox", { name: "Claude Работа" }).check();
  await setUp(page, "Claude Работа");
  await expect(settings).toHaveCount(3);
  await expect(button(page)).toHaveAccessibleName(isMobile ? "Режим: Только план" : "Режим: Спрашивает");
  await settings.first().click();
  await page.getByRole("option", { name: "Решает сам" }).click();
  await expect(button(page)).toHaveAccessibleName("Режимы разные");

  for (const name of ["Claude Основная", "Claude Работа", "Codex Основная"]) await page.getByRole("checkbox", { name }).uncheck();
  await expect(button(page)).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Codex Основная" }).check();
  await button(page).click();
  await page.getByRole("menuitemradio", { name: "Решает сам" }).click();
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(messageBox(page)).toBeVisible();
  expect(core.sent("POST /api/chats")[0]!.body.members).toEqual([{ accountId: "codex/own", mode: "auto" }]);
});
