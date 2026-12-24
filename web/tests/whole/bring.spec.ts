import { expect, test } from "./desk.ts";
import { connect } from "./steps.ts";

const MANY = 240;

test("everything from the terminal comes, and a crash of the Mac in the middle neither loses nor doubles anything", async ({ page, desk }) => {
  for (let place = 0; place < MANY; place += 1) {
    desk.talk(`${String(place).padStart(8, "0")}-1111-4111-8111-111111111111`, `Дело ${place + 1}`, ["Почини вход", "Готово"]);
  }
  await connect(page, desk);
  await page.goto(`${desk.url}/sessions`);
  await page.getByRole("button", { name: "Добавить все" }).click();
  await page.getByRole("dialog").getByRole("button", { name: `Добавить ${MANY}` }).click();
  const line = page.getByRole("region", { name: "Добавить из терминала" });
  await expect(line).toContainText(new RegExp(`Добавлено [1-9]\\d* из ${MANY}`));

  await desk.stop("SIGKILL");
  const { all } = desk.chats();
  expect(all).toBeGreaterThan(0);
  expect(all).toBeLessThan(MANY);
  await desk.start();
  await expect(line).toContainText(new RegExp(`Остановлено: \\d+ из ${MANY}`), { timeout: 15_000 });
  await line.getByRole("button", { name: "Продолжить" }).click();
  await expect(line).toContainText(`Добавлено ${MANY} разговоров`);
  expect(desk.chats()).toEqual({ all: MANY, titles: MANY });

  // Any of them goes on with what it knows.
  await page.goto(`${desk.url}/chats`);
  await page.getByRole("main").getByRole("link", { name: /^Дело \d+/ }).first().click();
  await page.getByRole("textbox", { name: "Сообщение" }).fill("который раз");
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(page.getByRole("article", { name: "Ответ: Claude" }).last()).toContainText("раз 2");
});
