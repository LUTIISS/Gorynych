import type { Page } from "@playwright/test";
import { manyThings } from "../mock/from-above.ts";
import { hindrances, inRussian, pastTheEdge, tooSmall } from "./checks.ts";
import { expect, isWide, test } from "./setup.ts";

const wide = (page: Page) => isWide(page.viewportSize()?.width);
const group = (page: Page, name: string | RegExp) => page.locator("main").getByRole("region", { name });
const ticks = (page: Page, name: string) => group(page, name).getByRole("listitem").getByRole("checkbox");
const button = (page: Page, name: string | RegExp) => page.locator("main").getByRole("button", { name, exact: true });

test("a folder full of different things says so, and one press puts every chat in its place", async ({ page, core }) => {
  manyThings(core);
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  await page.getByRole("link", { name: "Разложить по проектам: 9" }).click();
  await expect(page).toHaveURL(`${core.url}/project/me/sort`);
  await expect(page.locator("main")).toContainText("Переписка останется целой, файлы не сдвинутся, а агенты помнят разговор.");
  await expect(ticks(page, "recipes")).toHaveCount(4);
  await expect(group(page, "recipes")).toContainText("новый проект");
  await expect(group(page, "recipes")).toContainText("4 чата, ~/github/recipes");
  await expect(group(page, "studio-site")).not.toContainText("новый проект");
  await expect(group(page, "recipes").getByRole("listitem").first()).toContainText("правили 14 файлов");
  await expect(group(page, "recipes").getByRole("listitem").nth(2)).toContainText("читали 5 файлов");
  await expect(group(page, "telegram-bot").getByRole("listitem").nth(1)).toContainText("правили 2 файла, в копии reminders");
  await expect(group(page, "Диплом").getByRole("listitem")).toContainText("речь об этой папке");
  await button(page, "Перенести 9 чатов в 4 проекта").click();

  const result = page.getByRole("region", { name: "Переехали 9 чатов" });
  await expect(result.getByRole("heading")).toBeFocused();
  await expect(result.getByRole("link")).toHaveText(["recipes: 4 чата", "studio-site: 2 чата", "telegram-bot: 2 чата", "Диплом: 1 чат"]);
  const moves = core.sent("POST /api/chats/move").flatMap(({ body }) => body.moves as { chatId: string }[]);
  expect(moves.find(({ chatId }) => chatId === "tuesdays")).toEqual({
    chatId: "tuesdays",
    path: "/Users/me/github/telegram-bot",
    folder: "/Users/me/github/telegram-bot-trees/reminders",
  });
  const place = (id: string) => core.state.projects.find((project) => project.id === core.chat(id).projectId)?.name;
  expect(["search", "twice", "header", "contents", "disk"].map(place)).toEqual(["recipes", "telegram-bot", "studio-site", "Диплом", "me"]);
  // Nothing is left to be moved, and three chats are still here.
  await expect(group(page, "Остаются здесь: 3")).toBeVisible();
  await expect(page.locator("main").getByRole("checkbox")).toHaveCount(0);

  await result.getByRole("button", { name: "Вернуть всё" }).click();
  await expect(page.getByText("Всё снова на прежних местах")).toBeVisible();
  await expect(button(page, "Перенести 9 чатов в 4 проекта")).toBeVisible();
  expect(core.state.projects.map(({ id }) => id)).toEqual(["gorynych", "video-editor", "studio-site", "me"]);
  expect(core.state.chats.filter(({ projectId }) => projectId === "me")).toHaveLength(12);
});

test("a tick is taken away, and a chat that nobody understands is given a place by hand", async ({ page, core }) => {
  manyThings(core);
  await page.goto(`${core.url}/project/me/sort`);
  // The whole line is the tick.
  await ticks(page, "recipes").nth(2).click();
  await expect(button(page, "Перенести 8 чатов в 4 проекта")).toBeVisible();
  const all = group(page, "recipes").getByRole("checkbox", { name: "Все чаты о recipes" });
  await expect(all).toBeChecked({ indeterminate: true });
  const logs = group(page, "Остаются здесь: 3").getByRole("listitem").filter({ hasText: "Где бот и рецепты хранят логи" });
  await expect(logs).toContainText("о разном: recipes, telegram-bot");
  await logs.getByRole("combobox", { name: "Куда «Где бот и рецепты хранят логи»" }).click();
  await page.getByRole("option", { name: "telegram-bot" }).click();
  await expect(group(page, "telegram-bot").getByRole("listitem").last()).toContainText("место выбрано тобой");
  await expect(group(page, "Остаются здесь: 2")).toBeVisible();
  await expect(button(page, "Перенести 9 чатов в 4 проекта")).toBeVisible();
  // One press on the part takes all of them, one more none.
  await all.click();
  await expect(button(page, "Перенести 10 чатов в 4 проекта")).toBeVisible();
  await all.click();
  await expect(button(page, "Перенести 6 чатов в 3 проекта")).toBeVisible();
  await button(page, "Перенести 6 чатов в 3 проекта").click();
  await expect(page.getByRole("heading", { name: "Переехали 6 чатов" })).toBeVisible();
  expect(core.chat("search").projectId).toBe("me");
  expect(core.state.projects.find(({ id }) => id === core.chat("logs").projectId)?.path).toBe("/Users/me/github/telegram-bot");
  // Whatever was left out was seen: it stands there without its tick, and nobody offers it again.
  await expect(button(page, "Отметь, что перенести")).toBeDisabled();
  await expect(ticks(page, "recipes").first()).not.toBeChecked();
  await expect.poll(() => core.state.settings.settled).toEqual(["search", "card", "photos", "shopping"]);
  await page.reload();
  await expect(ticks(page, "recipes")).toHaveCount(4);
  await expect(ticks(page, "recipes").first()).not.toBeChecked();
  await expect(page.getByRole("link", { name: /^Разложить/ })).toHaveCount(0);
});

test("a chat in which somebody answers follows by itself as soon as they are done", async ({ page, core }) => {
  manyThings(core);
  core.setMember(core.actor("search").id, { state: "working" });
  await page.goto(`${core.url}/project/me/sort`);
  await expect(group(page, "recipes").getByRole("listitem").filter({ hasText: "Поиск по ингредиентам" })).toContainText("сейчас отвечают, переедет следом");
  await button(page, "Перенести 9 чатов в 4 проекта").click();
  await expect(page.getByRole("region", { name: "Переехали 8 чатов" })).toContainText("В одном чате ещё отвечают. Он переедет сам, как только закончат.");
  expect(core.chat("search").projectId).toBe("me");
  core.setMember(core.actor("search").id, { state: "idle" });
  await expect(page.getByRole("region", { name: "Переехали 9 чатов" })).toContainText("recipes: 4 чата");
  await expect(page.getByText("В одном чате ещё отвечают")).toHaveCount(0);
});

test("the offer can be put away for good, and the menu of the project still leads there", async ({ page, core }) => {
  manyThings(core);
  await page.goto(`${core.url}/${wide(page) ? "chat/safari" : ""}`);
  const offer = page.getByRole("link", { name: "Разложить по проектам: 9" });
  await offer.hover();
  await page.getByRole("button", { name: "Не предлагать для me" }).click();
  await expect(offer).toHaveCount(0);
  await expect(page.getByText("Больше не предложу. Разложить можно в меню проекта.")).toBeVisible();
  await expect.poll(() => core.state.settings.unsorted).toEqual(["me"]);
  await page.reload();
  const row = page.getByRole("link", { name: /^me/ }).first();
  await row.hover();
  await expect(offer).toHaveCount(0);
  await page.getByRole("button", { name: "Действия с проектом me" }).click();
  await page.getByRole("menuitem", { name: "Разложить по проектам" }).click();
  await expect(button(page, "Перенести 9 чатов в 4 проекта")).toBeVisible();
});

test("a project that is one thing is not to be sorted, and nobody offers it", async ({ page, core }) => {
  await page.goto(`${core.url}/project/gorynych/sort`);
  await expect(page.getByText("Это один проект, раскладывать здесь нечего.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Разложить/ })).toHaveCount(0);
  // Two chats are quicker moved by hand.
  manyThings(core);
  core.sorter.said[0]!.places = core.sorter.said[0]!.places.slice(1, 2);
  await page.reload();
  await expect.poll(() => core.sent("GET /api/sorting").length).toBeGreaterThan(1);
  await expect(page.getByRole("link", { name: /^Разложить/ })).toHaveCount(0);
});

test("when only the answer gets lost, all of them are found again and go back", async ({ page, core }) => {
  manyThings(core);
  core.failures.push({ request: "POST /api/chats/move", how: "lose" });
  await page.goto(`${core.url}/project/me/sort`);
  await button(page, "Перенести 9 чатов в 4 проекта").click();
  await expect(page.getByText(/^Переехали не все\./)).toBeVisible();
  // The Mac has done it, whatever has become of the answer.
  const result = page.getByRole("region", { name: "Переехали 5 чатов" });
  await result.getByRole("button", { name: "Вернуть всё" }).click();
  await expect(button(page, "Перенести 9 чатов в 4 проекта")).toBeVisible();
  expect(core.state.chats.filter(({ projectId }) => projectId === "me")).toHaveLength(12);
});

test("when the connection breaks in the middle, what has moved is known and goes back all the same", async ({ page, core }) => {
  manyThings(core);
  const first = core.hold("POST /api/chats/move");
  await page.goto(`${core.url}/project/me/sort`);
  await button(page, "Перенести 9 чатов в 4 проекта").click();
  await expect(button(page, "Переношу 0 из 9")).toBeDisabled();
  const others = core.hold("POST /api/chats/move");
  first();
  await expect(button(page, "Переношу 5 из 9")).toBeDisabled();
  core.failures.push({ request: "POST /api/chats/move", how: "refuse", problem: "Место на диске закончилось." });
  others();
  await expect(page.getByText("Переехали не все. Место на диске закончилось.")).toBeVisible();
  const result = page.getByRole("region", { name: "Переехали 5 чатов" });
  await expect(button(page, "Перенести 4 чата в 3 проекта")).toBeVisible();
  await result.getByRole("button", { name: "Вернуть всё" }).click();
  await expect(button(page, "Перенести 9 чатов в 4 проекта")).toBeVisible();
});

test("a chat says where it belongs once its agents have worked there, and one press moves it", async ({ page, core }) => {
  manyThings(core);
  core.setMember(core.actor("search").id, { state: "working" });
  await page.goto(`${core.url}/chat/search`);
  await expect(page.locator("main header").getByRole("link", { name: "me" })).toBeVisible();
  const line = page.getByText("Похоже, этот чат о recipes");
  await expect(line).toHaveCount(0);
  core.setMember(core.actor("search").id, { state: "idle" });
  await expect(line).toBeVisible();
  await page.getByRole("button", { name: "Перенести туда" }).click();
  await expect(page.getByText("«Поиск по ингредиентам» теперь в проекте recipes")).toBeVisible();
  await expect(page.locator("main header").getByRole("link", { name: "recipes" })).toBeVisible();
  await expect(line).toHaveCount(0);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(page.locator("main header").getByRole("link", { name: "me" })).toBeVisible();
  expect(core.state.projects.some(({ name }) => name === "recipes")).toBe(false);

  // Whoever says no is not asked about this chat again.
  await page.getByRole("button", { name: "Нет", exact: true }).click();
  await expect(line).toHaveCount(0);
  await expect.poll(() => core.state.settings.settled).toEqual(["search"]);
  await page.reload();
  await expect(page.locator("main header").getByRole("link", { name: "me" })).toBeVisible();
  await expect.poll(() => core.sent("GET /api/sorting").length).toBeGreaterThan(1);
  await expect(line).toHaveCount(0);
});

test("where a chat belongs is known as well when its answer was over within a second", async ({ page, core }) => {
  manyThings(core);
  const { said } = core.sorter;
  core.sorter.said = [];
  const asked = () => core.sent("GET /api/sorting").length;
  await page.goto(`${core.url}/chat/search`);
  await expect.poll(asked).toBeGreaterThan(0);
  await page.waitForTimeout(1300);
  const before = asked();
  const { id } = core.actor("search");
  core.setMember(id, { state: "working" });
  await expect.poll(asked).toBeGreaterThan(before);
  core.sorter.said = said;
  core.setMember(id, { state: "idle" });
  await expect(page.getByText("Похоже, этот чат о recipes")).toBeVisible();
});

for (const language of ["ru", "en"] as const) {
  test.describe(`in ${language}`, () => {
    test.use({ language });
    test("the page is within reach of everybody", async ({ page, core, isMobile }) => {
      manyThings(core);
      core.setMember(core.actor("twice").id, { state: "working" });
      if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
      const look = async (theme: string) => {
        expect(await hindrances(page), theme).toEqual([]);
        expect((await pastTheEdge(page)).past).toEqual([]);
        if (isMobile) expect(await tooSmall(page)).toEqual([]);
        if (language === "en") expect(await inRussian(page)).toEqual([]);
      };
      for (const theme of ["light", "dark"] as const) {
        core.putSettings({ theme });
        await page.goto(`${core.url}/project/me/sort`);
        await expect(page.locator("main").getByRole("checkbox").first()).toBeVisible();
        await look(theme);
      }
      await page.locator("main").getByRole("button", { name: /^(Перенести|Move) 9/ }).click();
      await expect(page.getByRole("button", { name: /^(Вернуть всё|Take it all back)$/ })).toBeVisible();
      await look("result");
    });
  });
}
