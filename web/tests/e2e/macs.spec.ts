import type { Page } from "@playwright/test";
import { letIn, test } from "./face-steps.ts";
import { expect, isWide } from "./setup.ts";
import { send, thread } from "./steps.ts";

const main = (page: Page) => page.getByRole("main");
const others = (page: Page) => main(page).getByRole("region", { name: "Другие Mac" });
const LINK = "https://gorynych.tail1.ts.net/connect#0123456789abcdef0123456789abcdef01234567";
/** The list of chats, wherever it is on this screen. */
const chats = (page: Page) => page.locator("[data-chats]").first();

test("a Mac is connected with a link, and its chats stand among the others", async ({ page, core, viewport }) => {
  await page.goto(`${core.url}/settings/devices`);
  const field = others(page).getByLabel("Ссылка с того Mac");
  await expect(others(page)).toContainText("Агенты, подписки и файлы останутся там.");
  await field.fill("claude.ai/code/session_1");
  await others(page).getByRole("button", { name: "Подключить Mac" }).click();
  await expect(others(page)).toContainText("Это не ссылка Горыныча.");
  await field.fill(LINK);
  await expect(others(page)).not.toContainText("Это не ссылка");
  await others(page).getByRole("button", { name: "Подключить Mac" }).click();
  await expect(page.locator("[data-notices]")).toContainText("Подключено: Mac mini. Чаты уже в списке.");
  await expect(field).toHaveValue("");
  await expect(others(page).getByRole("listitem")).toContainText("На связи, 2 чата");
  if (!isWide(viewport?.width)) await page.goto(`${core.url}/chats`);
  await expect(chats(page)).toContainText("Блог");
  await expect(chats(page).getByText("Mac mini").first()).toBeVisible();
  // The one that asks stands above all others, with the name of its Mac for whoever listens.
  await expect(chats(page).locator('[data-chat="~mini~images"]')).toContainText("Блог, Mac mini");
});

test("one talks in a chat of another Mac like in any other, and what is decided there is not offered here", async ({ page, core }) => {
  core.there.add();
  await page.goto(`${core.url}/chat/~mini~draft`);
  await expect(thread(page)).toContainText("План из трёх частей.");
  await expect(main(page)).toContainText("Mac mini");
  await send(page, "Дальше");
  await expect(thread(page)).toContainText("Сделано: Дальше");
  expect(core.sent("POST /api/chats/~mini~draft/messages").map(({ body }) => [body.text, body.to])).toEqual([["Дальше", ["~mini~draft-claude"]]]);
  await expect(main(page).getByRole("button", { name: "Участники и настройки" })).toHaveCount(0);
  await expect(main(page).getByRole("button", { name: /^Режим/ })).toHaveCount(0);
  // One can take the words along, and goes back in a chat on the Mac where it lives.
  await expect(thread(page).getByRole("button", { name: /^Скопировать/ }).first()).toBeAttached();
  await expect(thread(page).getByRole("button", { name: /^(Изменить|Спросить заново|Ответить заново)/ })).toHaveCount(0);
  // Nothing is asked for that the other Mac would not give (MAY in apps/server/src/mac.rs).
  const given = /^\/api\/(chats\/[^/]+\/(events|messages|look|line|replies|papers.*)|line\/.+|members\/[^/]+\/(stop|again)|asks\/.+|files\/.+)(\?|$)/;
  expect(core.requests.filter(({ path }) => path.includes("~mini") && !given.test(path)).map(({ path }) => path)).toEqual([]);
});

test("what an agent has made there is looked at here", async ({ page, core, viewport }) => {
  core.there.add();
  await page.goto(`${core.url}/chat/~mini~draft`);
  await thread(page).getByRole("link", { name: "план.md" }).or(thread(page).getByRole("button", { name: "план.md" })).first().click();
  await expect(page.getByText("Часть первая")).toBeVisible();
  // On a phone it lies over the chat.
  if (!isWide(viewport?.width)) await page.goBack();
  await main(page).getByRole("button", { name: "Файлы чата" }).click();
  await expect(page.getByText("план.md").last()).toBeVisible();
});

test("a question of an agent from there is answered here", async ({ page, core }) => {
  core.there.add();
  await page.goto(`${core.url}/chat/~mini~images`);
  await thread(page).getByRole("button", { name: "Разрешить", exact: true }).click();
  await expect.poll(() => core.sent("POST /api/asks/~mini~ask").map(({ body }) => body.allow)).toEqual([true]);
});

test("while it sleeps its chats can be read, and what is written meanwhile goes by itself when it is back", async ({ page, core }) => {
  core.there.add();
  await page.goto(`${core.url}/chat/~mini~draft`);
  await expect(thread(page)).toContainText("План из трёх частей.");
  core.there.change({ state: "away", since: new Date().toISOString() });
  const line = main(page).getByRole("status").filter({ hasText: "спит или без сети" });
  await expect(line).toContainText("Mac mini спит или без сети, был на связи сегодня, ");
  await expect(thread(page)).toContainText("План из трёх частей.");
  await send(page, "Когда проснёшься");
  await expect(thread(page)).toContainText("Когда проснёшься");
  await expect.poll(() => core.sent("POST /api/chats/~mini~draft/messages").length).toBeGreaterThan(0);
  await expect(thread(page).getByRole("status").filter({ hasText: "Ждёт связи" })).toBeVisible();
  core.there.change({ state: "here", since: undefined });
  await expect(line).toHaveCount(0);
  await expect(thread(page)).toContainText("Сделано: Когда проснёшься", { timeout: 15_000 });
});

test("a line that somebody opens on the way is told as such, with what one can do about it", async ({ page, core }) => {
  core.there.add("Mac mini", { state: "away", since: new Date().toISOString(), opened: true });
  await page.goto(`${core.url}/chat/~mini~draft`);
  await expect(main(page).getByRole("status").filter({ hasText: "Соединение с Mac mini кто-то вскрывает по дороге." })).toContainText(
    "Исключи адрес gorynych.tail1.ts.net из проверки антивируса",
  );
  await expect(main(page)).not.toContainText("спит");
  // Nor does it sleep in the sign beside the name of the project.
  const sign = main(page).getByTitle("Mac mini: Соединение вскрывают по дороге").first();
  await expect(sign.locator("svg")).toHaveClass(/triangle/);
  await page.goto(`${core.url}/settings/devices`);
  const row = others(page).getByRole("listitem");
  // The sentence is whole, and nothing is counted behind it.
  await expect(row.getByText("Чаты через него не идут.")).toHaveText(/ Исключи адрес gorynych\.tail1\.ts\.net из проверки или подключись из другой сети\.$/);
  core.there.change({ state: "here", since: undefined, opened: undefined });
  await expect(row).toContainText("На связи, 2 чата");
});

test("a chat that could not be read while its Mac was asleep is there as soon as it is back", async ({ page, core }) => {
  core.there.add();
  core.failures.push({ request: "GET /api/chats/~mini~draft/events", how: "refuse", status: 503, code: "away", problem: "Mac mini сейчас не отвечает" });
  core.there.macs[0]!.state = "away";
  await page.goto(`${core.url}/chat/~mini~draft`);
  await expect(main(page).getByRole("button", { name: "Повторить" })).toBeVisible();
  core.there.change({ state: "here" });
  await expect(thread(page)).toContainText("План из трёх частей.");
});

test("where many chats are chosen at once those of another Mac only keep their place", async ({ page, core }) => {
  core.there.add();
  await page.goto(`${core.url}/chats`);
  const row = (id: string) => main(page).locator(`[data-chat="${id}"]`);
  await row("safari").hover();
  await row("safari").getByRole("button", { name: /^Действия: / }).click();
  await page.getByRole("menuitem", { name: "Выбрать несколько" }).click();
  await expect(row("safari").getByRole("checkbox")).toBeChecked();
  await expect(row("~mini~draft")).toContainText("Черновик про змей");
  await expect(row("~mini~draft").getByRole("checkbox")).toHaveCount(0);
  await expect(row("~mini~draft").getByRole("link")).toHaveCount(0);
  await page.getByRole("button", { name: "Все в этом списке" }).click();
  const own = core.state.chats.filter(({ archived, deletedAt }) => !archived && !deletedAt).length;
  await expect(page.getByRole("group", { name: "Выбранные чаты" }).getByRole("status")).toHaveText(`Выбрано: ${own}`);
});

test("a chat of another Mac is pinned here like any other", async ({ page, core }) => {
  core.there.add();
  await page.goto(`${core.url}/chats`);
  const row = main(page).locator('[data-chat="~mini~draft"]').first();
  await row.hover();
  await row.getByRole("button", { name: /^Действия: / }).click();
  await expect(page.getByRole("menuitem", { name: "Переименовать" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Закрепить" }).click();
  await expect.poll(() => core.state.settings.pinnedChats).toEqual(["~mini~draft"]);
});

test("it gets another name, and goes with all its chats", async ({ page, core, viewport }) => {
  core.there.add();
  await page.goto(`${core.url}/settings/devices`);
  const row = others(page).getByRole("listitem");
  await row.getByRole("button", { name: "Что сделать: Mac mini" }).click();
  await page.getByRole("menuitem", { name: "Назвать иначе" }).click();
  await page.getByRole("dialog").getByLabel("Название").fill("Шкаф");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(row).toContainText("Шкаф");
  await row.getByRole("button", { name: "Что сделать: Шкаф" }).click();
  await page.getByRole("menuitem", { name: "Отключить" }).click();
  await page.getByRole("alertdialog", { name: "Отключить «Шкаф»?" }).getByRole("button", { name: "Отключить" }).click();
  await expect(row).toHaveCount(0);
  if (!isWide(viewport?.width)) await page.goto(`${core.url}/chats`);
  await expect(chats(page)).not.toContainText("Шкаф");
});

test("when it has been disconnected over there its chats are gone, and one reads why and what to do", async ({ page, core }) => {
  core.there.add();
  await page.goto(`${core.url}/chat/~mini~draft`);
  await expect(main(page)).toContainText("План из трёх частей");
  core.there.change({ state: "strange", projects: [], chats: [], rev: 2 });
  await expect(main(page)).toContainText("Mac mini больше не пускает этот Mac. Подключить снова можно новой ссылкой, в настройках «Телефон и доступ».");
});

test("where it has come in it stands among the devices, with what it may do and what happens when it is cut off", async ({ page, core }) => {
  const day = new Date().toISOString();
  core.devices.push({ id: "other", name: "MacBook", createdAt: day, seenAt: day, current: false, mac: true });
  await page.goto(`${core.url}/settings/devices`);
  const row = main(page).getByRole("listitem").filter({ hasText: "MacBook" });
  await expect(row).toContainText("пишет агентам и может разрешить им всё, что можно разрешить здесь");
  await row.getByRole("button", { name: "Отключить MacBook" }).click();
  const asked = page.getByRole("alertdialog");
  await expect(asked).toContainText("Чаты с этого Mac там сразу пропадут.");
  await asked.getByRole("button", { name: "Отключить", exact: true }).click();
  await expect(row).toHaveCount(0);
});

test("from a phone far away the face is shown once more before a Mac is let in", async ({ page, core, context, phone }) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings/devices`);
  await others(page).getByLabel("Ссылка с того Mac").fill(LINK);
  core.pass(6);
  await others(page).getByRole("button", { name: "Подключить Mac" }).click();
  await expect(others(page).getByRole("listitem")).toContainText("Mac mini");
  expect(phone.asked).toHaveLength(1);
});
