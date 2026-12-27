import type { Page } from "@playwright/test";
import { someBrief, someTraces } from "../mock/briefs.ts";
import { fromAbove } from "../mock/from-above.ts";
import { numberOf } from "../mock/history.ts";
import { expect, test } from "./setup.ts";
import { messageBox } from "./steps.ts";
import { block, face, linesOf, openOverview, overview, wordsOf } from "./overview-steps.ts";

/** The person has pressed the button before. */
const agreed = { settings: { briefs: true } };
const line = "Порядок готов, на живых данных ещё не проверен";
const chatRow = (page: Page, name: string) => page.getByRole("main").getByRole("link", { name });

test("whoever comes back to a chat reads what waits for them, what it is about, where it stands and what is left", async ({ page, core }) => {
  Object.assign(core.state, agreed);
  core.briefs.put("order", someBrief());
  core.briefs.traces.order = someTraces();
  await page.goto(`${core.url}/chat/order`);
  await openOverview(page, "Чат");
  await expect(overview(page).getByRole("region", { name: "Ждёт тебя" })).toContainText("Codex ждёт ответа");
  await expect(overview(page).getByRole("region", { name: "Ждёт тебя" })).toContainText("pnpm dev --port 5290");
  await expect(overview(page)).toContainText("Самый заполненный аккаунт должен всегда стоять первым");
  await expect(overview(page).getByText(line)).toBeVisible();
  await expect(linesOf(page, "Дальше")).toHaveCount(2);
  await expect(linesOf(page, "Сделано").first()).toHaveText(/Порядок считает byFullness/);
  await expect(linesOf(page, "Решили")).toHaveCount(1);
  const behind = block(page, "Что изменилось");
  await expect(behind.getByRole("listitem")).toHaveText([
    "Пул-реквест #41",
    "Самый заполненный аккаунт стоит первым",
    "Ещё 1 коммит",
    "3 файла без коммита",
    "Агенты работали 1 ч 12 мин",
  ]);
  await expect(behind.getByRole("link", { name: "Открыть пул-реквест #41 на GitHub" })).toHaveAttribute("href", /pull\/41$/);
  await behind.getByRole("button", { name: "Ещё 1 коммит" }).click();
  await expect(behind).toContainText("Тесты порядка");
});

test("a commit of a chat leads to its place in the history of the project", async ({ page, core }) => {
  fromAbove(core);
  Object.assign(core.state, agreed);
  core.briefs.put("order", someBrief());
  const traces = someTraces();
  core.briefs.traces.order = { ...traces, commits: [{ ...traces.commits[0]!, hash: numberOf("order").slice(0, 7) }] };
  await page.goto(`${core.url}/chat/order`);
  await openOverview(page, "Чат");
  const commit = block(page, "Что изменилось").getByRole("listitem").filter({ hasText: "Самый заполненный аккаунт стоит первым" });
  await commit.hover();
  await commit.getByRole("button", { name: "Действия с коммитом «Самый заполненный аккаунт стоит первым»" }).click();
  await page.getByRole("menuitem", { name: "Показать в истории проекта" }).click();
  await expect(page).toHaveURL(/\/project\/gorynych\/history\?at=/);
  await expect(page.locator("main").getByRole("button", { name: "Самый заполненный аккаунт стоит первым", exact: true })).toHaveAttribute("aria-expanded", "true");
});

test("the first overview of a chat begins with a press, and from then on they come by themselves", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Чат");
  await expect(overview(page).getByText(/^Claude Haiku \S+ прочитает чат и напишет, что вышло/)).toBeVisible();
  expect(core.sent("POST /api/briefs")).toHaveLength(0);
  await overview(page).getByRole("button", { name: "Собрать" }).click();
  await expect(overview(page).getByText("Читаю чат, обычно это меньше минуты")).toBeVisible();
  await expect.poll(() => core.state.settings.briefs).toBe(true);
  core.briefs.written("safari", someBrief());
  await expect(linesOf(page, "Дальше")).toHaveCount(2);

  // Another chat with something new in it asks by itself, and the old words stay until there are others.
  const old = new Date(Date.now() - 3 * 3_600_000).toISOString();
  core.briefs.put("order", someBrief({ at: old, seq: 0 }));
  await page.goto(`${core.url}/chat/old`);
  core.briefs.put("old", someBrief({ at: old, seq: 0 }));
  await page.reload();
  if (isMobile) await openOverview(page, "Чат");
  await expect(overview(page).getByText("Собираю новую")).toBeVisible();
  await expect(linesOf(page, "Дальше")).toHaveCount(2);
  core.briefs.notWritten("old", "Модель думала слишком долго");
  await expect(overview(page).getByRole("alert")).toContainText("Модель думала слишком долго");
  await expect(linesOf(page, "Дальше")).toHaveCount(2);
});

test("the person corrects the overview of a chat, and it is kept on the Mac", async ({ page, core }) => {
  Object.assign(core.state, agreed);
  core.briefs.put("safari", someBrief());
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Чат");
  await linesOf(page, "Дальше").first().getByRole("checkbox").click();
  await expect.poll(() => core.briefs.brief("safari").left[0]!.done).toBe(true);
  const add = block(page, "Дальше").getByRole("textbox", { name: "Что ещё сделать" });
  await add.fill("Спросить Аню");
  await add.press("Enter");
  await expect.poll(() => core.briefs.brief("safari").left.map(({ text }) => text)).toContain("Спросить Аню");
  await wordsOf(linesOf(page, "Решили").first()).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Сортируем по сумме");
  await page.keyboard.press("Enter");
  await expect.poll(() => core.briefs.brief("safari").decided[0]).toMatchObject({ text: "Сортируем по сумме", byHand: true });

  const about = overview(page).getByRole("button", { name: /^Самый заполненный аккаунт должен/ });
  await about.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Порядок аккаунтов");
  await page.keyboard.press("Enter");
  await expect(overview(page).getByRole("button", { name: "Порядок аккаунтов" })).toBeVisible();
  await expect.poll(() => core.briefs.brief("safari")).toMatchObject({ about: "Порядок аккаунтов", byHand: true });
});

test("every line leads to the message that it has come from", async ({ page, core, isMobile }) => {
  Object.assign(core.state, agreed);
  const { seq } = core.events.find(({ chatId, body }) => chatId === "safari" && body.kind === "user")!;
  const brief = someBrief();
  core.briefs.put("safari", { ...brief, done: [{ ...brief.done[0]!, from: seq }, brief.done[1]!] });
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Чат");
  const [first, second] = [linesOf(page, "Сделано").first(), linesOf(page, "Сделано").nth(1)];
  await expect(second.getByRole("button", { name: /^Показать в чате/ })).toHaveCount(0);
  if (isMobile) {
    await first.getByRole("button", { name: /^Действия/ }).tap();
    await page.getByRole("menuitem", { name: "Показать в чате" }).tap();
    // It makes way for the chat.
    await expect(overview(page)).toHaveCount(0);
  } else await first.getByRole("button", { name: /^Показать в чате/ }).click();
  await expect(page).toHaveURL(new RegExp(`/chat/safari\\?at=${seq}`));
});

test("the overview has two faces, and the one that was chosen stays from chat to chat", async ({ page, core, isMobile }) => {
  Object.assign(core.state, agreed);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Чат");
  await expect(overview(page).getByRole("region", { name: "Задачи" })).toHaveCount(0);
  await face(page, "Проект").check();
  await expect(overview(page).getByRole("region", { name: "Задачи" })).toBeVisible();
  await expect.poll(() => core.state.settings.overview).toMatchObject({ face: "project" });
  await page.goto(`${core.url}/chat/order`);
  if (isMobile) await openOverview(page);
  await expect(face(page, "Проект")).toBeChecked();
});

test("in the list of all chats one line says where each of them stands", async ({ page, core }) => {
  Object.assign(core.state, agreed);
  core.briefs.put("cases", someBrief({ stands: "Тексты двух кейсов готовы, третий ждёт фото" }));
  await page.goto(`${core.url}/chats`);
  await expect(chatRow(page, "Тексты для трёх кейсов")).toContainText("Тексты двух кейсов готовы, третий ждёт фото");
  // Those that are seen are asked about, all in one question, and the Mac knows which of them have something new.
  await expect.poll(() => core.sent("POST /api/briefs").length).toBe(1);
  const { chats, ifOld } = core.sent("POST /api/briefs")[0]!.body as { chats: string[]; ifOld: boolean };
  expect(ifOld).toBe(true);
  expect(chats.length).toBeGreaterThan(3);
  // Whoever has switched it off sees none of it.
  core.putSettings({ briefs: null });
  await expect(chatRow(page, "Тексты для трёх кейсов")).not.toContainText("третий ждёт фото");
});

test("on a phone the head of the chat says where it stands, and a press shows the rest", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "a wide screen has room for both");
  Object.assign(core.state, agreed, { settings: { briefs: true, overview: { face: "project" } } });
  await page.goto(`${core.url}/chat/safari`);
  const head = page.getByRole("main").locator("header");
  await expect(head.getByRole("link", { name: "gorynych" })).toBeVisible();
  core.briefs.put("safari", someBrief());
  await expect(head.getByRole("link", { name: "gorynych" })).toBeHidden();
  // Whoever has come back gets a fresh one, if there is something new.
  await expect.poll(() => core.sent("POST /api/briefs").map(({ body }) => body)).toEqual([{ chats: ["safari"], ifOld: true }]);
  await head.getByRole("button", { name: `Сводка: ${line}` }).tap();
  await expect(face(page, "Чат")).toBeChecked();
  await expect(linesOf(page, "Дальше")).toHaveCount(2);
  await expect(messageBox(page)).not.toBeInViewport();
});

test.describe("in English", () => {
  test.use({ language: "en" });

  test("the overview of a chat says the same", async ({ page, core }) => {
    Object.assign(core.state, agreed);
    core.briefs.put("safari", someBrief());
    await page.goto(`${core.url}/chat/safari`);
    await openOverview(page, "Чат");
    await expect(overview(page).getByText("The order is ready, not checked with live data yet")).toBeVisible();
    await expect(overview(page).getByRole("region", { name: "Next" }).getByRole("listitem")).toHaveCount(2);
    await expect(face(page, "Чат")).toBeChecked();
  });
});
