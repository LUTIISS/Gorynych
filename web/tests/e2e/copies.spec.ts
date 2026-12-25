import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromTerminal } from "../mock/from-terminal.ts";
import { letIn, test } from "./face-steps.ts";
import { expect, isWide } from "./setup.ts";
import { folderDialog, openFolder } from "./folder-steps.ts";

const main = (page: Page) => page.getByRole("main");
const section = (page: Page) => main(page).getByRole("region", { name: "Где мои чаты" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Вернуть из копии" });
const notice = (page: Page, words: string) => page.locator("[data-notices]").filter({ hasText: words });
/** Nothing goes on with the copies until the answer is called. */
function hold(core: MockCore): () => void {
  let goOn = () => {};
  core.copies.gate = new Promise((resolve) => {
    goOn = resolve;
  });
  return goOn;
}
/** As the service marks the page for a window of the app. */
const inTheApp = (page: Page, url: string) =>
  page.route(`${url}/**`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace("<html", "<html data-app") });
  });

test("the settings say where the chats are, when they were copied last, and make a copy with a press", async ({ page, core }) => {
  await page.goto(`${core.url}/settings#copies`);
  const own = section(page);
  await expect(own).toContainText("~/Library/Application Support/Gorynych");
  await expect(own).toContainText("Если удалить приложение, они останутся");
  await expect(own.getByRole("status")).toContainText(/Последняя копия: (сегодня|вчера), \d\d:\d\d/);
  await expect(own.getByRole("status")).toContainText("12,4 МБ, и 48 МБ занимают файлы из чатов");
  await expect(own).toContainText("~/Gorynych Backups");
  await expect(own).toContainText("Входов, ключей и паролей в копии нет.");

  const goOn = hold(core);
  await own.getByRole("button", { name: "Сделать копию" }).click();
  await expect(own.getByRole("status")).toContainText("Делаю копию");
  await expect(own.getByRole("button", { name: "Сделать копию" })).toBeDisabled();
  goOn();
  await expect(own.getByRole("status")).toContainText("12,6 МБ");
  await expect(own.getByRole("button", { name: "Сделать копию" })).toBeEnabled();

  // One that has failed is not passed over in silence.
  core.copies.problem = "На диске нет места";
  await own.getByRole("button", { name: "Сделать копию" }).click();
  await expect(own.getByRole("alert")).toHaveText("Копия не получилась. На диске нет места");
});

test("chats that are missing come back from a copy, and it is said before how many", async ({ page, core, viewport }) => {
  core.copies.lost = Array.from({ length: 12 }, (_, place) => `Потерянный чат ${place + 1}`);
  await page.goto(`${core.url}/settings#copies`);
  await section(page).getByRole("button", { name: "Вернуть из копии" }).click();
  await expect(dialog(page)).toContainText("То, что есть сейчас, останется как есть и на всякий случай сначала тоже сохранится.");
  await expect(dialog(page).getByRole("radio")).toHaveCount(4);
  await expect(dialog(page).getByRole("radio").first()).toBeChecked();
  await expect(dialog(page).getByRole("status")).toHaveText("В ней 48 чатов, здесь нет 12.");

  // In another one everything is here already.
  core.copies.inside = { chats: 30, missing: 0 };
  await dialog(page).getByRole("radio").nth(1).check();
  await expect(dialog(page).getByRole("status")).toHaveText("Все 30 из этой копии уже здесь.");
  await expect(dialog(page).getByRole("button", { name: "Вернуть из копии" })).toBeDisabled();
  core.copies.inside = { chats: 48, missing: 12 };
  await dialog(page).getByRole("radio").first().check();
  const goOn = hold(core);
  await dialog(page).getByRole("button", { name: "Вернуть 12 чатов" }).click();
  await expect(dialog(page)).toHaveCount(0);
  // It goes on while one is somewhere else.
  if (isWide(viewport?.width)) await page.getByRole("complementary").getByRole("link", { name: "Все чаты" }).click();
  else await page.getByRole("navigation").getByRole("link", { name: /^Чаты/ }).click();
  await expect(page.getByRole("link", { name: "Возвращаю чаты: 0 из 12" })).toBeVisible();
  goOn();
  await expect(notice(page, "Вернулось 12 чатов")).toBeVisible();
  // Of a project with many chats the rest is behind "show all".
  await expect(main(page).locator("[data-chat]").filter({ hasText: /Потерянный чат \d+/ }).first()).toBeVisible();
  expect(core.sent("POST /api/copies/").map(({ path }) => decodeURIComponent(path))).toEqual([`/api/copies/${core.copies.list[0]!.name}/return`]);
});

test("a copy that cannot be read says so, and another one can be chosen", async ({ page, core }) => {
  core.failures.push({ request: "GET /api/copies/", how: "refuse", problem: "Эта копия не читается" });
  await page.goto(`${core.url}/settings?open=return#copies`);
  await expect(dialog(page).getByRole("alert")).toHaveText("Эта копия не читается");
  await expect(dialog(page).getByRole("button", { name: "Вернуть из копии" })).toBeDisabled();
  await dialog(page).getByRole("radio").nth(2).check();
  await expect(dialog(page).getByRole("button", { name: "Вернуть 12 чатов" })).toBeEnabled();
});

test("copies can lie in another folder, and in the usual one again", async ({ page, core }) => {
  await page.goto(`${core.url}/settings#copies`);
  await section(page).getByRole("button", { name: "Другая папка" }).click();
  await openFolder(page, "Projects");
  await folderDialog(page).getByRole("button", { name: "Хранить в «Projects»" }).click();
  await expect(folderDialog(page)).toHaveCount(0);
  await expect(section(page)).toContainText("~/Projects/Gorynych Backups");
  await expect(section(page).getByRole("status")).toContainText("Копий пока нет");
  // No project has come of it.
  expect(core.sent("POST /api/projects")).toEqual([]);
  await section(page).getByRole("button", { name: "Обычная папка" }).click();
  await expect(section(page).getByRole("button", { name: "Обычная папка" })).toHaveCount(0);
  expect(core.sent("PUT /api/copies/folder").map(({ body }) => body)).toEqual([{ path: "/Users/me/Projects" }, { path: null }]);
});

test("in the app a copy is shown in the Finder, and all chats can be saved as files", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/settings#copies`);
  await expect(section(page).getByRole("button", { name: "Показать в Finder" })).toHaveCount(0);
  const saved = page.waitForEvent("download");
  await section(page).getByRole("link", { name: "Скачать" }).click();
  // WebKit writes a space as an underscore on Linux.
  expect((await saved).suggestedFilename().normalize("NFC").replace("_", " ")).toBe("Чаты 2026-12-24.zip");
  test.skip(isMobile, "the app is on the Mac");
  await inTheApp(page, core.url);
  await page.reload();
  await section(page).getByRole("button", { name: "Показать в Finder" }).click();
  await expect.poll(() => core.sent("POST /api/copies/reveal").length).toBe(1);
  expect(core.sent("POST /api/copies/reveal")[0]!.body).toEqual({ name: core.copies.list[0]!.name });
});

test("a phone is told what only the Mac can do", async ({ page, core, context, phone }) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings#copies`);
  await expect(section(page)).toContainText("Вернуть чаты из копии и выбрать другую папку можно на самом Mac.");
  await expect(section(page).getByRole("button", { name: "Сделать копию" })).toBeEnabled();
  for (const name of ["Вернуть из копии", "Другая папка", "Показать в Finder"]) {
    await expect(section(page).getByRole("button", { name })).toHaveCount(0);
  }
});

test("on a new Mac the copies are offered first, and then what is in the terminal", async ({ page, core }) => {
  fromTerminal(core);
  core.state.chats = [];
  await page.goto(`${core.url}/new`);
  const found = page.getByRole("heading", { name: "Нашлась копия твоих чатов" });
  await expect(found).toBeVisible();
  await expect(main(page)).toContainText("В подписки нужно будет войти заново.");
  await expect(page.getByRole("heading", { name: "В терминале уже есть" })).toHaveCount(0);
  await main(page).getByRole("button", { name: "Не сейчас" }).click();
  await expect(notice(page, "Вернуть чаты можно и потом: настройки, «Где мои чаты»")).toBeVisible();
  await expect(found).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "В терминале уже есть 10 разговоров" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "В терминале уже есть 10 разговоров" })).toBeVisible();
  await expect(found).toHaveCount(0);
});

test("one press on a new Mac, and the chats are back", async ({ page, core }) => {
  core.state.chats = [];
  core.copies.lost = ["Почини вход", "Собери меню"];
  await page.goto(`${core.url}/chats`);
  await main(page).getByRole("button", { name: "Вернуть из копии" }).click();
  await expect(main(page).locator("[data-chat]").filter({ hasText: "Почини вход" })).toBeVisible();
  await expect(notice(page, "Вернулись 2 чата")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Нашлась копия твоих чатов" })).toHaveCount(0);
});

test("a Mac that does not answer is asked again", async ({ page, core }) => {
  core.failures.push({ request: "GET /api/copies", how: "refuse", problem: "Диск не читается" });
  await page.goto(`${core.url}/settings#copies`);
  await expect(section(page).getByRole("alert")).toContainText("Диск не читается");
  await section(page).getByRole("button", { name: "Повторить" }).click();
  await expect(section(page).getByRole("button", { name: "Сделать копию" })).toBeVisible();
});
