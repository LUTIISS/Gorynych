import type { Page } from "@playwright/test";
import { type Desk, expect, test } from "./desk.ts";

const lane = (page: Page, name: string) => page.getByRole("article", { name: `Ответ: ${name}`, exact: true });

async function say(page: Page, words: string) {
  await page.getByRole("textbox", { name: "Сообщение" }).fill(words);
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
}

async function connect(page: Page, desk: Desk) {
  await page.goto(desk.link());
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page).toHaveURL(`${desk.url}/`);
}

/** Begins a chat in the only project there is, and adds that project first if need be. */
async function begin(page: Page, desk: Desk, members: string[], words: string) {
  await page.goto(`${desk.url}/new`);
  const choice = page.getByRole("checkbox");
  await expect(choice.first()).toBeVisible();
  const add = page.getByRole("button", { name: "Добавить проект" });
  if (await page.getByText("Чат живёт в папке проекта").isVisible()) {
    await add.click();
    await page.getByRole("button", { name: "Добавить проект Мой проект" }).click();
  }
  await expect(page.getByRole("combobox", { name: "Проект" })).toHaveText("Мой проект");
  for (const box of await choice.all()) await box.uncheck();
  for (const name of members) await page.getByRole("checkbox", { name }).check();
  await page.getByRole("textbox", { name: "С чего начать" }).fill(words);
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(page).toHaveURL(/\/chat\//);
}

test("from a link to two subscriptions that answer at once, and a crash of the Mac loses nothing", async ({
  page,
  desk,
}) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная", "Codex Основная"], "который раз");
  await expect(lane(page, "Claude")).toContainText("раз 1");
  await expect(lane(page, "Codex")).toContainText("раз 1");
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 2");
  await expect(lane(page, "Codex").last()).toContainText("раз 2");

  await desk.stop("SIGKILL");
  await expect(page.getByText("Нет связи с Mac, переподключаюсь")).toBeVisible();
  await desk.start();
  await expect(page.getByText("Нет связи с Mac, переподключаюсь")).toHaveCount(0, { timeout: 15_000 });
  await say(page, "который раз");
  // The programs were started anew and still go on with the same conversations.
  await expect(lane(page, "Claude").last()).toContainText("раз 3");
  await expect(lane(page, "Codex").last()).toContainText("раз 3");
  await page.reload();
  await expect(page.getByRole("article", { name: "Твоё сообщение" })).toHaveCount(3);
  await expect(lane(page, "Claude")).toHaveCount(3);
});

for (const [member, account] of [
  ["Claude", "Claude Основная"],
  ["Codex", "Codex Основная"],
  ["Antigravity", "Antigravity Основная"],
] as const) {
  test(`a permission reaches the person, and the answer reaches ${member}`, async ({ page, desk }) => {
    await connect(page, desk);
    await begin(page, desk, [account], "команда");
    await expect(page.getByText("rm -rf dist").first()).toBeVisible();
    await page.getByRole("button", { name: "Разрешить" }).click();
    await expect(lane(page, member)).toContainText("Ответ был: да");
    await expect(page.getByRole("button", { name: "Разрешить" })).toHaveCount(0);

    await say(page, "команда");
    await page.getByRole("button", { name: "Добавить пояснение" }).click();
    await page.getByLabel("Пояснение").fill("папка нужна");
    await page.getByRole("button", { name: "Отказать" }).click();
    await expect(lane(page, member).filter({ hasText: "папка нужна" }).last()).toBeVisible();
    await expect(lane(page, member).last()).not.toContainText("Ответ был: да");
  });

  test(`${member} stops when told to, and hears the next message`, async ({ page, desk }) => {
    await connect(page, desk);
    await begin(page, desk, [account], "медленно 2000");
    await expect(lane(page, member)).toContainText("кусок3");
    await page.getByRole("button", { name: `Остановить: ${member}` }).click();
    await expect(lane(page, member)).toContainText("Остановлено");
    await say(page, "привет");
    await expect(lane(page, member).last()).toContainText("Ты сказал: привет");
  });
}

test("a question is answered with a press", async ({ page, desk }) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "вопрос");
  await page.getByRole("button", { name: /^Синий/ }).click();
  await expect(lane(page, "Claude")).toContainText("Выбрано: Синий");
});

test("a second subscription is signed in from the page, and both answer in one chat", async ({ page, desk }) => {
  await connect(page, desk);
  await page.goto(`${desk.url}/accounts`);
  await page.getByRole("button", { name: "Добавить аккаунт Claude" }).click();
  await page.getByLabel("Как его назвать").fill("Работа");
  await page.getByRole("button", { name: "Добавить и войти" }).click();
  await expect(page.getByRole("link", { name: "Открыть страницу" })).toHaveAttribute("href", /^https:\/\/claude\.example/);
  await page.getByLabel("Код со страницы").fill("good");
  await page.getByRole("button", { name: "Подтвердить" }).click();
  await expect(page.getByText("Вход выполнен")).toBeVisible();

  await begin(page, desk, ["Claude Основная", "Claude Работа"], "среда");
  await expect(lane(page, "Claude Основная")).toContainText("CLAUDE_CONFIG_DIR=нет");
  await expect(lane(page, "Claude Работа")).toContainText(/CLAUDE_CONFIG_DIR=\S+\/accounts\/claude\/Работа/);
});

test("the device that is disconnected sees nothing more", async ({ page, desk }) => {
  await connect(page, desk);
  await page.goto(`${desk.url}/devices`);
  await page.getByRole("button", { name: /^Отключить/ }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Отключить" }).click();
  await expect(page.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
});

test("a browser that was sent to the plain address finds its way to the right one", async ({ page, desk }) => {
  await connect(page, desk);
  await page.goto(`${desk.url.replace("fugue.localhost", "localhost")}/accounts`);
  await expect(page).toHaveURL(`${desk.url}/accounts`);
  await expect(page.getByRole("heading", { level: 1, name: "Подписки" })).toBeVisible();
});
