import { expect, test } from "./desk.ts";
import { begin, connect, lane, say } from "./steps.ts";

test("the data were cleaned away together with the app, and a new installation brings the chats back", async ({ page, desk, context }) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "Кодовое слово: сова");
  await expect(lane(page, "Claude")).toContainText("Ты сказал: Кодовое слово: сова");
  await page.goto(`${desk.url}/settings#copies`);
  const own = page.getByRole("region", { name: "Где мои чаты" });
  await expect(own.getByRole("status")).toContainText("Копий пока нет");
  await own.getByRole("button", { name: "Сделать копию" }).click();
  await expect(own.getByRole("status")).toContainText(/Последняя копия: сегодня, \d\d:\d\d/);

  await desk.stop();
  desk.cleanAway();
  await context.clearCookies();
  await desk.start();
  await connect(page, desk);
  await page.goto(`${desk.url}/new`);
  await expect(page.getByRole("heading", { name: "Нашлась копия твоих чатов" })).toBeVisible();
  await page.getByRole("button", { name: "Вернуть из копии" }).click();
  await expect(page.locator("[data-notices]").filter({ hasText: "Вернулся 1 чат" })).toBeVisible();

  await page.goto(`${desk.url}/chats`);
  await page.getByRole("main").getByRole("link", { name: /Кодовое слово: сова/ }).click();
  await expect(lane(page, "Claude")).toContainText("Ты сказал: Кодовое слово: сова");
  // It goes on, and here the program even still knows it.
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 2");
});
