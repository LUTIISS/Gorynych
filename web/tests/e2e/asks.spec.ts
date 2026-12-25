import type { Page } from "@playwright/test";
import type { Question } from "../../src/api/types.ts";
import type { Actor, MockCore } from "../mock/core.ts";
import { expect, test } from "./setup.ts";
import { boxOf, lanes, thread } from "./steps.ts";

const color: Question = {
  id: "0",
  question: "Какой цвет у подложки?",
  many: false,
  options: [{ label: "Графит", description: "Как у карточек" }, { label: "Песок" }],
};
const places: Question = { id: "1", question: "Где её показать?", many: true, options: [{ label: "Телефон" }, { label: "iPad" }] };

test("a permission is given with one press, and the card becomes a quiet line", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/order`);
  const card = page.getByRole("region", { name: "Codex просит разрешения Команда" });
  await expect(card.getByText("pnpm dev --port 5290")).toBeVisible();
  await card.getByRole("button", { name: "Разрешить" }).click();
  await expect(card).toHaveCount(0);
  await expect(lanes(page, "Codex")).toContainText("Разрешено: Команда pnpm dev --port 5290");
  expect(core.sent("POST /api/asks/")[0]!.body).toEqual({ allow: true });
  await expect(page.getByRole("button", { name: /ждёт ответа/ })).toHaveCount(0);
});

test("what the mode allows by itself leaves no trace but the action", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const lane = lanes(page, "Claude");
  await expect(lane).toContainText("Обрыв не случайный");
  // Everything that this chat ever shows, also for a blink.
  await page.evaluate(() => {
    const watched = window as unknown as { asked: boolean };
    watched.asked = false;
    const look = () => {
      if (document.querySelector("[data-open-ask]") || document.body.innerText.includes("Разрешено")) watched.asked = true;
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const claude = core.actor("video");
  const command = { tool: "Команда", title: "pnpm test", detail: "pnpm test" };
  const letGo = claude.askTheMode(command);
  await page.waitForTimeout(200);
  letGo();
  claude.tool("Команда", "pnpm test");
  await expect(lane).toContainText("Команда pnpm test");
  expect(await page.evaluate(() => (window as unknown as { asked: boolean }).asked)).toBe(false);
  await expect(page.getByRole("button", { name: /ждёт ответа/ })).toHaveCount(0);
  await expect(page).toHaveTitle(/^\(1\) /);
});

/** Under enough empty lines a command looks like another one, and the scrollbar shows itself only while one scrolls. */
test("a command that goes on below the edge of its box shows that it does", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  core.actor("video").ask({ tool: "Команда", title: "ls -la src", detail: `ls -la src${"\n".repeat(60)}rm -rf ~/Documents` });
  const box = page.getByRole("region", { name: /^Claude просит разрешения/ }).getByRole("region");
  await expect(box).toBeVisible();
  expect(await box.evaluate((one) => one.scrollHeight > one.clientHeight)).toBe(true);
  // The shades at its edges stay where they are, and what covers them at the end goes along with the words.
  await expect(box).toHaveCSS("background-attachment", "local, local, scroll, scroll, scroll");
});

test("a refusal goes with an explanation", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/order`);
  await page.getByRole("button", { name: "Добавить пояснение" }).click();
  const note = page.getByLabel("Пояснение");
  await expect(note).toBeFocused();
  await note.fill("Сервер уже запущен");
  await page.getByRole("button", { name: "Отказать" }).click();
  await expect(lanes(page, "Codex")).toContainText("Отказано: Команда pnpm dev --port 5290");
  expect(core.sent("POST /api/asks/")[0]!.body).toEqual({ allow: false, note: "Сервер уже запущен" });
});

test("a tool of a server is allowed for good with a button of its own, away from the usual yes", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const claude = core.actor("video");
  const tool = { tool: "Инструмент", title: "figma: use_figma", detail: '{ "file": "Главная" }' };
  claude.ask({ ...tool, always: "figma/use_figma" });
  const card = page.getByRole("region", { name: "Claude просит разрешения Инструмент figma: use_figma" });
  const forever = card.getByRole("button", { name: "Разрешать всегда" });
  await expect(forever).toHaveAccessibleDescription(
    "Или раз и навсегда: о «figma: use_figma» больше никто не спросит, ни в одном чате. Передумать можно в настройках.",
  );
  // A hand in a hurry is well above it.
  const [yes, always] = [await boxOf(card.getByRole("button", { name: "Разрешить" })), await boxOf(forever)];
  expect(always.y - (yes.y + yes.height)).toBeGreaterThan(20);
  // Whoever explains something means this time only.
  await card.getByRole("button", { name: "Добавить пояснение" }).click();
  await expect(forever).toHaveCount(0);
  await card.getByLabel("Пояснение").fill("Только на первой странице");
  await card.getByRole("button", { name: "Разрешить" }).click();
  await expect(card).toHaveCount(0);

  claude.ask({ ...tool, always: "figma/use_figma" });
  await forever.click();
  await expect(card).toHaveCount(0);
  expect(core.sent("POST /api/asks/").map(({ body }) => body)).toEqual([
    { allow: true, note: "Только на первой странице" },
    { allow: true, always: true },
  ]);
  expect(core.state.settings.allowed).toEqual(["figma/use_figma"]);

  // Most asks are for this one time only.
  claude.ask({ tool: "Команда", title: "git push", detail: "git push" });
  await expect(page.getByRole("button", { name: "Разрешить" })).toBeVisible();
  await expect(forever).toHaveCount(0);
});

test("an answer that did not get through can be given again", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/order`);
  core.failures.push({ request: "/api/asks/", how: "drop" });
  const allow = page.getByRole("button", { name: "Разрешить" });
  await allow.click();
  await expect(page.getByText("Ответ не дошёл. Нет связи с Mac.")).toBeVisible();
  await allow.click();
  await expect(allow).toHaveCount(0);
});

test("a question with one answer is answered by its button", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  core.actor("video").ask({ tool: "Вопрос", title: "Вопрос", questions: [color] });
  await page.getByRole("button", { name: "Графит Как у карточек" }).click();
  const lane = lanes(page, "Claude").last();
  await expect(lane.getByRole("definition")).toHaveText("Графит");
  expect(core.sent("POST /api/asks/")[0]!.body).toEqual({ allow: true, answers: { "0": ["Графит"] } });
});

test("a question is answered with own words", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  core.actor("video").ask({ tool: "Вопрос", title: "Вопрос", questions: [color] });
  const answer = page.getByRole("button", { name: "Ответить" });
  await expect(answer).toBeDisabled();
  await page.getByRole("textbox", { name: "Свой ответ" }).fill("Как в старой панели");
  await answer.click();
  await expect(lanes(page, "Claude").last().getByRole("definition")).toHaveText("Как в старой панели");
  expect(core.sent("POST /api/asks/")[0]!.body).toEqual({ allow: true, answers: { "0": ["Как в старой панели"] } });
});

test("several questions are answered together, some with several answers", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  core.actor("video").ask({ tool: "Вопрос", title: "Вопрос", questions: [color, places] });
  const answer = page.getByRole("button", { name: "Ответить" });
  const first = page.getByRole("group", { name: "Какой цвет у подложки?" });
  const second = page.getByRole("group", { name: "Где её показать?" });
  await first.getByRole("button", { name: "Графит" }).click();
  await first.getByRole("button", { name: "Песок" }).click();
  await expect(first.getByRole("button", { name: "Графит" })).toHaveAttribute("aria-pressed", "false");
  await expect(answer).toBeDisabled();
  await second.getByRole("button", { name: "Телефон" }).click();
  await second.getByRole("button", { name: "iPad" }).click();
  await second.getByRole("textbox", { name: "Свой ответ" }).fill("Часы");
  await answer.click();
  await expect(lanes(page, "Claude").last().getByRole("definition")).toHaveText(["Песок", "Телефон, iPad, Часы"]);
  expect(core.sent("POST /api/asks/")[0]!.body).toEqual({
    allow: true,
    answers: { "0": ["Песок"], "1": ["Телефон", "iPad", "Часы"] },
  });
});

test("a plan is read as text, and a change of a file as a change", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const claude = core.actor("video");
  claude.ask({ tool: "План", title: "План готов. Выполнять?", detail: "1. Убрать **измерение**\n2. Проверить" });
  await expect(page.getByRole("region", { name: /План готов\. Выполнять\?/ }).getByRole("listitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Разрешить" }).click();
  // Asked before the answer has arrived, the next one would find Claude at work and not waiting.
  await expect(page.getByRole("button", { name: "Разрешить" })).toHaveCount(0);
  claude.ask({ tool: "Правка", title: "src/a.ts", detail: "/p/src/a.ts\n\n- const a = 1;\n+ const a = 2;" });
  const card = page.getByRole("region", { name: "Claude просит разрешения Правка src/a.ts" });
  await expect(card.getByText("+ const a = 2;")).toHaveClass(/text-success/);
  await expect(card.getByText("- const a = 1;")).toHaveClass(/text-danger/);
});

test("an ask out of sight is a press away", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  const claude = core.actor("video");
  claude.ask({ tool: "Вопрос", title: "Вопрос", questions: [color] });
  await expect(page.getByText("Какой цвет у подложки?").first()).toBeVisible();
  claude.say(Array.from({ length: 80 }, (_, line) => `Пока ждём, строка ${line}.`).join("\n\n"));

  const way = page.getByRole("button", { name: "Claude ждёт ответа" });
  await way.click();
  const card = page.getByRole("region", { name: "Claude спрашивает" });
  await expect(card).toBeInViewport({ ratio: 0.6 });
  await expect(way).toHaveCount(0);
  const view = await boxOf(thread(page));
  expect((await boxOf(card)).y).toBeGreaterThan(view.y);
});

/** Claude has asked, and then Codex, whose place is beside it or below, has written more than a page of history. */
async function openAfter(page: Page, core: MockCore, ask: Parameters<Actor["ask"]>[0]) {
  const codex = core.actor("order", 1);
  codex.finish("stopped");
  core.actor("order", 0).ask(ask);
  for (let line = 0; line < 230; line += 1) codex.say(`Строка ${line}.`);
  await page.goto(`${core.url}/chat/order`);
  await expect(page.getByText("Строка 229.")).toBeInViewport();
}

test("an ask that is further up than the loaded part of the chat is found by itself", async ({ page, core, isMobile }) => {
  await page.addInitScript(() => {
    const watched = window as unknown as { hasShown: boolean };
    const isWay = ({ textContent }: Element) => textContent === "Claude ждёт ответа";
    const look = () => (watched.hasShown ||= [...document.querySelectorAll("main button")].some(isWay));
    new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await openAfter(page, core, { tool: "Команда", title: "pnpm add sharp", detail: "pnpm add sharp" });
  const card = page.getByRole("region", { name: "Claude просит разрешения Команда" });
  const way = page.getByRole("button", { name: "Claude ждёт ответа" });
  // On a phone it lies above, and a button leads there. Beside a long answer it goes along, and nobody has to look for it.
  if (isMobile) await way.click();
  await expect(card).toBeInViewport({ ratio: 1 });
  await expect(way).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { hasShown: boolean }).hasShown)).toBe(isMobile);
  // It stays there also when it grows.
  await card.getByRole("button", { name: "Добавить пояснение" }).click();
  await page.keyboard.type("Yes");
  await expect(card.getByRole("button", { name: "Разрешить" })).toBeInViewport({ ratio: 1 });
  await card.getByRole("button", { name: "Разрешить" }).click();
  await expect(lanes(page, "Claude")).toContainText("Разрешено");
});

test("questions that do not fit into the view are read from the first one, and a button leads there", async ({ page, core }) => {
  const questions = [1, 2, 3, 4].map((id) => ({ ...color, id: String(id), question: `Какой цвет у подложки ${id}?` }));
  await openAfter(page, core, { tool: "Вопрос", title: "Вопрос", questions });
  await page.getByRole("button", { name: "Claude ждёт ответа" }).click();
  await expect(page.getByText("Какой цвет у подложки 1?")).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Claude ждёт ответа" })).toHaveCount(0);
});

test("a chat that waits stands first in the list until it is answered", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/order`);
  await expect(page).toHaveTitle("(1) Порядок лимитов в боковой панели, Горыныч");
  await page.getByRole("button", { name: "Разрешить" }).click();
  await expect(page).toHaveTitle("Порядок лимитов в боковой панели, Горыныч");
});
