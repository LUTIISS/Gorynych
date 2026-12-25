import type { Page } from "@playwright/test";
import { finished } from "../mock/briefs.ts";
import { block, face, linesOf, openOverview, overview, overviewButton } from "./overview-steps.ts";
import { deck, seenIn } from "./paper-steps.ts";
import { expect, test } from "./setup.ts";

const main = (page: Page) => page.getByRole("main");
const row = (page: Page, words: string) => overview(page).getByRole("listitem").filter({ hasText: words });
const LEFT = "Проверить 3, решить 1";

/** Said in the chat, and to whom. */
const messages = (core: { sent(request: string): { body: any }[] }) =>
  core.sent("POST /api/chats/safari/messages").map(({ body: { text, to } }) => ({ text, to }));

test("finished work says in the chat what it leaves to the person, and a press shows it", async ({ page, core, isMobile }) => {
  finished(core);
  await page.goto(`${core.url}/chat/safari`);
  await expect(overview(page), "nothing opens by itself").toHaveCount(0);
  const line = isMobile ? main(page).locator("header").getByRole("button", { name: `Сводка: ${LEFT}` }) : main(page).getByRole("button", { name: LEFT });
  await line.click();
  await expect(face(page, "Чат")).toBeChecked();
  await expect(overview(page)).toContainText("Подложку держит сама вкладка");
  if (!isMobile) await expect(line, "it is all there, beside the chat").toHaveCount(0);
  await expect(linesOf(page, "Проверить")).toHaveCount(3);
  await expect(linesOf(page, "Решить")).toHaveCount(1);
  // The steps of the plan: what is done lies folded.
  await expect(block(page, "Дальше")).toContainText("3 из 5");
  await expect(linesOf(page, "Дальше")).toHaveCount(2);
  await block(page, "Дальше").getByRole("button", { name: "Сделано 3 шага" }).click();
  await expect(linesOf(page, "Дальше")).toHaveCount(5);
  // What the outcome is about comes first.
  const names = await overview(page).getByRole("heading", { level: 3 }).allTextContents();
  expect(names.slice(0, 3)).toEqual(["Проверить", "Решить", "Дальше"]);
});

test("each line opens what it is about: a page, a file beside the chat, or a command to be copied", async ({ page, core }) => {
  finished(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Чат");
  const link = row(page, "Открой лимиты").getByRole("link", { name: "Открыть страницу" });
  await expect(link).toHaveAttribute("href", `${core.url}/accounts`);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(row(page, "Прогони тесты").getByRole("button", { name: "Скопировать команду" })).toHaveAttribute("title", "pnpm exec playwright test tabs --project=webkit");
  // An address that no browser opens is only a word.
  core.briefs.put("safari", { check: [{ id: "x", text: "Открой это", done: false, open: "javascript:alert(1)" }] });
  await expect(row(page, "Открой это")).toBeVisible();
  await expect(row(page, "Открой это").getByRole("link")).toHaveCount(0);
  // With something on its desk the pretend Mac draws pictures as well.
  deck(core);
  finished(core);
  await row(page, "Посмотри на снимок").getByRole("link", { name: "old-orchestrator.webp" }).click();
  await expect(seenIn(page).getByRole("img", { name: "old-orchestrator.webp" })).toBeVisible();
});

test("what is fine gets a tick, and everything else goes to the agent together, in one message", async ({ page, core }) => {
  finished(core);
  const [claude, codex] = core.chat("safari").members.map(({ id }) => id);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Чат");
  await row(page, "Открой лимиты").getByRole("checkbox").click();
  await expect.poll(() => core.chat("safari").yours).toEqual({ check: 2, decide: 1 });

  await row(page, "Прогони тесты").getByRole("button", { name: /^Не так/ }).click();
  await page.keyboard.type("Один тест красный");
  await overview(page).getByRole("button", { name: "К замечаниям" }).click();
  await expect(row(page, "Прогони тесты")).toContainText("Ещё не отправлено");
  await row(page, "Посмотри на снимок").getByRole("button", { name: /^Не так/ }).click();
  await page.keyboard.type("Это старый снимок");
  await overview(page).getByRole("button", { name: "К замечаниям" }).click();
  // Thought better of it.
  await row(page, "Посмотри на снимок").getByRole("button", { name: /^Убрать/ }).click();
  await expect(overview(page).getByRole("button", { name: "Отправить 1 замечание" })).toBeVisible();

  await row(page, "Анимацию вкладок").getByRole("button", { name: /^Ответить/ }).click();
  await page.keyboard.type("Оставляем");
  await overview(page).getByRole("button", { name: "К ответам" }).click();
  expect(messages(core), "nothing has gone yet").toEqual([]);
  await overview(page).getByRole("button", { name: "Отправить 2 ответа" }).click();
  // Each to whoever has said the line.
  await expect
    .poll(() => messages(core))
    .toEqual([
      { text: "> Прогони тесты вкладок в WebKit\nОдин тест красный", to: [codex] },
      { text: "> Анимацию вкладок оставляем или убираем совсем?\nОставляем", to: [claude] },
    ]);
  await expect(row(page, "Прогони тесты")).toHaveCount(0);
  await expect(linesOf(page, "Решить")).toHaveCount(0);
  await expect(overview(page).getByRole("button", { name: /^Отправить/ })).toHaveCount(0);
});

test("Enter puts a remark to the others, with Command it goes at once, and Escape only closes the field", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "there are no such keys");
  finished(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Чат");
  await row(page, "Прогони тесты").getByRole("button", { name: /^Не так/ }).click();
  await page.keyboard.type("Передумал");
  await page.keyboard.press("Escape");
  await expect(row(page, "Прогони тесты").getByRole("textbox")).toHaveCount(0);
  await expect(overview(page)).toBeVisible();
  // The hand on the keyboard stays where it was.
  await expect(row(page, "Прогони тесты").getByRole("button", { name: /^Не так/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Один тест красный");
  await page.keyboard.press("Enter");
  await expect(row(page, "Прогони тесты")).toContainText("Ещё не отправлено");
  await expect(row(page, "Прогони тесты").getByRole("button", { name: "Один тест красный" })).toBeFocused();
  await row(page, "Открой лимиты").getByRole("button", { name: /^Не так/ }).click();
  await page.keyboard.type("Прыгает");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect
    .poll(() => messages(core).map(({ text }) => text))
    .toEqual(["> Прогони тесты вкладок в WebKit\nОдин тест красный\n\n> Открой лимиты и пролистай: подложка стоит на месте\nПрыгает"]);
});

test("words that were begun under a line are never lost: another line keeps them, and so does closing the overview", async ({ page, core, isMobile }) => {
  finished(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Чат");
  await row(page, "Прогони тесты").getByRole("button", { name: /^Не так/ }).click();
  await page.keyboard.type("Один тест красный");
  await row(page, "Открой лимиты").getByRole("button", { name: /^Не так/ }).click();
  await expect(row(page, "Прогони тесты")).toContainText("Ещё не отправлено");
  await page.keyboard.type("Прыгает, когда");
  // One looks at the work once more, and comes back.
  if (isMobile) await overview(page).getByRole("button", { name: "Назад" }).click();
  else await overviewButton(page).click();
  await expect(overview(page)).toHaveCount(0);
  await openOverview(page, "Чат");
  const field = row(page, "Открой лимиты").getByRole("textbox");
  await expect(field).toHaveValue("Прыгает, когда");
  await expect(field, "it was not opened just now").not.toBeFocused();
  // The overview that comes meanwhile has no such line any more.
  core.briefs.put("safari", { check: [] });
  await expect(linesOf(page, "Проверить")).toHaveCount(2);
  await expect(field).toHaveValue("Прыгает, когда");
});

test("the line in the chat goes when new work begins", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "on a phone it stands in the head of the chat, and that has a test of its own");
  finished(core);
  await page.goto(`${core.url}/chat/safari`);
  await expect(main(page).getByRole("button", { name: LEFT })).toBeVisible();
  const actor = core.actor("safari", 1);
  core.sayTo("safari", "Дальше", [core.chat("safari").members[1]!.id]);
  await expect(main(page).getByRole("button", { name: LEFT })).toHaveCount(0);
  await new Promise(setImmediate);
  actor.say("Готово.");
  actor.finish();
  await expect(main(page).getByText("Готово.")).toBeVisible();
  await expect(main(page).getByRole("button", { name: LEFT })).toHaveCount(0);
  // Another overview is on its way, and until it is there nobody knows what is left.
  core.briefs.onMake = () => {};
  await page.request.post(`${core.url}/api/briefs`, { data: { chats: ["safari"] }, headers: { "x-gorynych": "1" } });
  await expect(main(page).getByText("Смотрю, что проверить")).toBeVisible();
});
