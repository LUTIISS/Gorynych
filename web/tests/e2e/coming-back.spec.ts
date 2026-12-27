import type { Page } from "@playwright/test";
import { someBrief, someTraces, withBriefs } from "../mock/briefs.ts";
import type { MockCore } from "../mock/core.ts";
import { breakOff, queue } from "../mock/waiting.ts";
import { catchCopies } from "./message-steps.ts";
import { openOverview, overview } from "./overview-steps.ts";
import { expect, test } from "./setup.ts";

const HOUR = 3_600_000;

/** The person has gone five hours ago. Since then one chat has ended well and one has not. */
function awayForHours(core: MockCore) {
  core.away = { since: new Date(Date.now() - 5 * HOUR).toISOString(), until: new Date().toISOString() };
  core.chat("safari").unread = true;
}

/** Somebody is at the Mac. A page that was opened a moment ago does not listen yet, and says so by showing nothing. */
async function moveAbout(page: Page, to: number) {
  await expect(page.getByRole("main").getByRole("link", { name: "Уведомление после" })).toBeVisible();
  await page.mouse.move(to, to, { steps: 3 });
}

/** Which of its two names it has depends on the hour, and that has a test of its own. */
const meanwhile = (page: Page, place: "main" | "complementary" = "main") =>
  page.getByRole(place).getByRole("list", { name: /^(За ночь|Пока тебя не было)$/ });

test("whoever comes back after hours finds on top what has ended meanwhile, each with a line about where it stands", async ({
  page,
  core,
  isMobile,
}) => {
  withBriefs(core);
  awayForHours(core);
  await page.goto(`${core.url}/chats`);
  const news = meanwhile(page);
  if (!isMobile) {
    await expect(page.getByRole("main").getByRole("link", { name: "Уведомление после" })).toBeVisible();
    expect(core.sent("POST /api/here"), "a page that is only open says nothing about where the person is").toHaveLength(0);
    await page.mouse.move(300, 300, { steps: 3 });
  }
  await expect(news.getByRole("listitem")).toHaveCount(2);
  await expect(news.getByRole("listitem").first()).toContainText("Подложка готова в обеих темах, ждёт твоего слова");
  await expect(news.getByRole("listitem").last()).toContainText("Не нашли причину");
  // Each is in one place, and what had ended before is no news of these hours.
  await expect(page.getByRole("main").getByRole("link", { name: "Подложка вкладки" })).toHaveCount(1);
  await expect(page.getByRole("main").getByRole("link", { name: "Тексты для трёх" })).toHaveCount(1);
  // They are asked about first, in one question.
  const asked = () => core.sent("POST /api/briefs").map(({ body }) => (body as { chats: string[] }).chats);
  await expect.poll(asked).toContainEqual(["safari", "toast"]);

  // It goes when it was looked at, one by one or all at once.
  await news.getByRole("link").first().click();
  await expect.poll(() => core.chat("safari").unread).toBe(false);
  await page.goBack();
  await expect(news.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("main").getByRole("button", { name: "Отметить всё прочитанным" }).click();
  await expect(news).toHaveCount(0);
  await expect.poll(() => core.chat("toast").unread).toBe(false);
});

test("the sidebar has them too, and says of every chat under the pointer where it stands", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no sidebar");
  withBriefs(core);
  awayForHours(core);
  await page.goto(`${core.url}/new`);
  const sidebar = page.getByRole("complementary", { name: "Боковая панель" });
  await expect(sidebar.getByRole("link", { name: "Тексты для трёх" })).toBeVisible();
  await expect(meanwhile(page, "complementary")).toHaveCount(0);
  await page.mouse.move(700, 300, { steps: 3 });
  await expect(meanwhile(page, "complementary").getByRole("listitem")).toHaveCount(2);
  await expect(meanwhile(page, "complementary")).toContainText("Подложка готова в обеих темах");
  await sidebar.getByRole("link", { name: "Тексты для трёх" }).hover();
  await expect(page.getByRole("tooltip")).toContainText("Два текста готовы, для третьего нужны фото");
  // While somebody waits for the person, that is what counts.
  await sidebar.getByRole("link", { name: "Порядок лимитов" }).hover();
  await expect(page.getByRole("tooltip")).toContainText("Codex ждёт ответа");

  // The one that is being read keeps its place, and goes when the next one is opened.
  const news = meanwhile(page, "complementary").getByRole("listitem");
  await news.first().getByRole("link").click();
  await expect.poll(() => core.chat("safari").unread).toBe(false);
  await page.mouse.move(700, 300, { steps: 3 });
  await expect(news).toHaveText([/^Подложка вкладки/, /^Уведомление после/]);
  await news.last().getByRole("link").click();
  await page.mouse.move(710, 310, { steps: 3 });
  await expect(news).toHaveText([/^Уведомление после/]);
});

test("the search finds a chat by where it stands, and the board says it on its card", async ({ page, core }) => {
  withBriefs(core);
  await page.goto(`${core.url}/chats?open=search&q=`);
  await page.getByRole("combobox").fill("сервер побольше");
  const found = page.getByRole("dialog").getByRole("option", { name: /^Загрузка видео/ });
  await expect(found).toContainText("Ждёт сервер побольше; загрузка частями работает");
  await expect(found.locator("mark")).toHaveCount(2);
  await page.goto(`${core.url}/board?column=review`);
  const card = page.locator("[data-card=cases]");
  await expect(card).toContainText("Два текста готовы, для третьего нужны фото");
  await expect.poll(() => core.sent("POST /api/briefs").length).toBeGreaterThan(0);
});

test("an overview goes to a colleague as Markdown, and to the next agent as the beginning of a new chat", async ({ page, core }) => {
  const copied = await catchCopies(page);
  withBriefs(core);
  core.briefs.put("order", someBrief());
  core.briefs.traces.order = someTraces();
  await page.goto(`${core.url}/chat/order`);
  await openOverview(page, "Чат");
  await overview(page).getByRole("button", { name: "Скопировать", exact: true }).click();
  await expect(overview(page).getByRole("button", { name: "Скопировано" })).toBeVisible();
  const words = (await copied())["text/plain"]!;
  expect(words).toMatch(/^# Порядок лимитов в боковой панели\n\nСамый заполненный аккаунт/);
  expect(words).toContain("## Дальше\n\n- [ ] ");
  expect(words).toContain("- [Пул-реквест #41](https://github.com/studio/site/pull/41)");

  await overview(page).getByRole("button", { name: "Продолжить в новом чате" }).click();
  await expect(page).toHaveURL(/\/new\?project=gorynych$/);
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue(`Продолжаем начатое в другом чате. Вот что известно:\n\n${words}`);
});

test("messages that do not go on by themselves are told before everything else", async ({ page, core }) => {
  withBriefs(core);
  queue(core);
  // Both begin in the next moment, and only then an answer can break off.
  await new Promise(setImmediate);
  breakOff(core);
  core.briefs.put("queue", someBrief());
  await page.goto(`${core.url}/chat/queue`);
  await openOverview(page, "Чат");
  const first = overview(page).getByRole("region").first();
  await expect(first).toHaveAccessibleName("Ждёт тебя");
  await expect(first).toContainText("Claude не закончил ответ, очередь ждёт");
  await expect(first).toContainText(/В очереди \d сообщени/);
});

test("the first time it is asked whether a line may be written about each of them, and a no is for good", async ({ page, core }) => {
  awayForHours(core);
  await page.goto(`${core.url}/chats`);
  await moveAbout(page, 300);
  const offer = page.getByText(/^Claude Haiku \S+ может написать о каждом чате по строке/);
  await expect(offer).toBeVisible();
  await expect(meanwhile(page).getByRole("listitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Не надо" }).click();
  await expect(offer).toHaveCount(0);
  await expect.poll(() => core.state.settings.briefs).toBe(false);
  await page.reload();
  await moveAbout(page, 310);
  await expect(meanwhile(page).getByRole("listitem")).toHaveCount(2);
  await expect(offer).toHaveCount(0);
  expect(core.sent("POST /api/briefs")).toHaveLength(0);

  core.putSettings({ briefs: null });
  // What was written before the chat went on is not said any more as soon as another one is on its way.
  core.briefs.put("safari", { stands: "Ещё не начали", at: "2026-01-01T10:00:00.000Z" });
  await page.getByRole("button", { name: "Написать", exact: true }).click();
  await expect.poll(() => core.state.settings.briefs).toBe(true);
  await expect(meanwhile(page).getByRole("listitem").first()).toContainText("Читаю, что вышло");
  await expect(meanwhile(page).getByRole("listitem").first()).not.toContainText("Ещё не начали");
  await expect(offer).toHaveCount(0);
  core.briefs.written("safari", someBrief({ stands: "Подложка готова, осталось влить" }));
  await expect(meanwhile(page).getByRole("listitem").first()).toContainText("Подложка готова, осталось влить");
});
