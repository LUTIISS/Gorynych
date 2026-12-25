import type { Page } from "@playwright/test";
import { fromLibrary } from "../mock/from-library.ts";
import { arrived, attach, paper } from "./file-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { isHeard, microphone, pretend } from "./voice-steps.ts";

const html = (page: Page) => page.locator("html");
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
/** Something only this very page knows: one that is loaded anew has another. */
const mark = (page: Page) => page.evaluate(() => ((window as { mark?: number }).mark ??= Math.random()));
const russian = (page: Page) => page.getByRole("textbox", { name: "Сообщение" });
const english = (page: Page) => page.getByRole("textbox", { name: "Message" });

test("the language is chosen in the settings, and every device speaks it at once, right where it is", async ({ page, core, context }) => {
  const other = await context.newPage();
  await other.goto(`${core.url}/chat/safari`);
  await expect(russian(other)).toBeVisible();
  await page.goto(`${core.url}/settings/look`);
  await expect(page).toHaveTitle(/Вид, Горыныч$/);
  const languages = page.getByRole("radiogroup", { name: "Язык" });
  // Nobody has chosen yet, so it is what the Mac has spoken so far.
  await expect(languages.getByRole("radio", { name: "Русский" })).toBeChecked();
  // Pressed and not checked: the page may be another one before anybody can look at the radio again.
  await languages.getByRole("radio", { name: "English" }).click();

  await expect(title(page, "Look")).toBeVisible();
  await expect(html(page)).toHaveAttribute("lang", "en");
  await expect(page).toHaveTitle(/Look, Gorynych$/);
  await expect(page).toHaveURL(`${core.url}/settings/look`);
  expect(core.sent("PATCH /api/settings").map(({ body }) => body)).toEqual([{ language: "en" }]);
  const now = page.getByRole("radiogroup", { name: "Language" });
  await expect(now.getByRole("radio", { name: "English" })).toBeChecked();
  // Read aloud in its own voice, whatever the page speaks.
  await expect(now.getByText("Русский")).toHaveAttribute("lang", "ru");
  await expect(english(other)).toBeVisible();
  await expect(other).toHaveURL(`${core.url}/chat/safari`);

  // The Mac itself speaks English too, so nothing has to be loaded for that.
  core.ofTheMac = "en";
  const before = await mark(page);
  await now.getByRole("radio", { name: "Same as the Mac" }).click();
  await expect.poll(() => core.state.settings).toEqual({ language: "system" });
  await page.waitForTimeout(500);
  expect(await mark(page)).toBe(before);
  await now.getByRole("radio", { name: "Русский" }).click();
  await expect(title(page, "Вид")).toBeVisible();
  await expect(russian(other)).toBeVisible();
});

test("a device that comes later begins in the language, before it knows anything else", async ({ page, core }) => {
  core.putSettings({ language: "en" });
  const letGo = core.hold("GET /api/stream");
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("status", { name: "Loading" }).first()).toBeVisible();
  const before = await mark(page);
  letGo();
  await expect(english(page)).toBeVisible();
  expect(await mark(page)).toBe(before);
});

test("what was typed is still there after the change, wherever it was typed", async ({ page, core }) => {
  fromLibrary(core);
  const asked: string[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  await page.goto(`${core.url}/skills/yours%3Aux-copy`);
  await page.getByRole("button", { name: "Править" }).click();
  await page.getByRole("textbox", { name: "Имя", exact: true }).fill("ux-words");
  const go = (path: string) => page.evaluate((path) => window.history.pushState(null, "", path), path);
  await go("/new");
  await page.getByRole("textbox", { name: "С чего начать" }).fill("Начни с простого");
  await go("/chat/safari");
  core.failures.push({ request: "/messages", how: "refuse", problem: "Не сегодня" });
  await russian(page).fill("Это не дошло");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByText("Не доставлено.")).toBeVisible();
  await attach(page, paper("смета.pdf"));
  await arrived(page);
  await russian(page).fill("А это ещё не отправлено");

  // Somebody chooses it on another device.
  core.putSettings({ language: "en" });
  await expect(english(page)).toHaveValue("А это ещё не отправлено", { timeout: 10_000 });
  // The browser has not asked whether to leave, though a skill is not saved: it comes along.
  expect(asked).toEqual([]);
  await expect(page.getByRole("list", { name: "Attached" }).getByRole("listitem")).toHaveText(/смета\.pdf/);
  await expect(page.getByText("Не сегодня")).toBeVisible();
  await page.getByRole("button", { name: "Send again" }).click();
  await expect.poll(() => core.sent("/messages").map(({ body }) => body.text)).toEqual(["Это не дошло", "Это не дошло"]);
  // The file goes along though its bytes were left behind.
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => core.sent("/messages").at(-1)!.body).toMatchObject({ text: "А это ещё не отправлено", files: [expect.any(String)] });
  await go("/new");
  await expect(page.getByRole("textbox", { name: "What to start with" })).toHaveValue("Начни с простого");
  await go("/skills/yours%3Aux-copy");
  await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("ux-words");
});

/** For so long nothing is loaded anew. */
async function stays(page: Page, ms: number) {
  const before = await mark(page);
  await page.waitForTimeout(ms);
  expect(await mark(page)).toBe(before);
}

test("nothing is loaded under the hands: the next letter and a field that nobody keeps come first", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  // Letter after letter, more slowly than the page would need for it.
  await russian(page).pressSequentially("пишу", { delay: 100 });
  core.putSettings({ language: "en" });
  await russian(page).pressSequentially(" и пишу дальше", { delay: 150 });
  await expect(russian(page)).toHaveValue("пишу и пишу дальше");
  await expect(english(page)).toHaveValue("пишу и пишу дальше");

  // The name of the chat is only in its field until it is saved.
  await page.goto(`${core.url}/chat/safari?open=settings`);
  const name = page.getByRole("textbox", { name: "Chat title" });
  await name.fill("Начатое имя");
  core.putSettings({ language: "ru" });
  await stays(page, 3000);
  await expect(name).toHaveValue("Начатое имя");
  // Taken back, it is the name that the Mac has. The dialog stays, in the other language now.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Название чата" })).toHaveValue("Подложка вкладки растягивается в Safari");
  await page.keyboard.press("Escape");
  await expect(russian(page)).toBeVisible();
});

test("what is under way comes first: a recording, a file, a message that the Mac has not answered yet", async ({ page, core }) => {
  await pretend(page);
  await page.goto(`${core.url}/chat/safari`);
  await microphone(page).click();
  await isHeard(page);
  core.putSettings({ language: "en" });
  await stays(page, 1000);
  // The Mac speaks English already, and the page does not yet.
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(english(page)).toHaveValue("Check the sign-in.");
  await english(page).fill("");

  const letGo = core.hold("POST /api/files");
  await attach(page, paper("смета.pdf"));
  core.putSettings({ language: "ru" });
  // Longer than the page waits for the next letter.
  await stays(page, 3000);
  letGo();
  await expect(russian(page)).toBeVisible();
  await expect(page.getByRole("list", { name: "Приложено" }).getByRole("listitem")).toHaveCount(1);

  const answer = core.hold("/messages");
  await russian(page).fill("Уже уходит");
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  core.putSettings({ language: "en" });
  await stays(page, 3000);
  answer();
  await expect(english(page)).toHaveValue("");
  await expect(page.getByText("Уже уходит")).toHaveCount(1);
  expect(core.sent("/messages")).toHaveLength(1);
});

test("the settings say it when something still keeps the page from changing: a file that did not get through is only here", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  core.failures.push({ request: "POST /api/files", how: "drop" });
  await attach(page, paper("смета.pdf"));
  const again = page.getByRole("button", { name: "Ещё раз", exact: true });
  await expect(again).toBeVisible();
  const go = (path: string) => page.evaluate((path) => window.history.pushState(null, "", path), path);
  await go("/settings/look");
  await page.getByRole("radio", { name: "English" }).click();
  await expect(page.getByText("Страница перейдёт на него, как только здесь не останется недописанного.")).toBeVisible();
  await go("/chat/safari");
  await again.click();
  await expect(english(page)).toBeVisible();
  await expect(page.getByRole("list", { name: "Attached" }).getByRole("listitem")).toHaveText(/смета\.pdf/);
});

test("a copy of the page that was kept from before the change is no trap: it is loaded once more and never again", async ({ page, core }) => {
  // As when the Mac was asleep and the worker has given out what it had.
  const built = await (await fetch(`${core.url}/settings/look`)).text();
  core.putSettings({ language: "en" });
  let loads = 0;
  await page.route("**/settings/look", async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    loads += 1;
    await route.fulfill({ body: built, contentType: "text/html; charset=utf-8" });
  });
  await page.goto(`${core.url}/settings/look`);
  await expect(title(page, "Look")).toBeVisible();
  await page.waitForTimeout(1500);
  expect(loads).toBe(2);
  // Whoever listens hears it with an English voice.
  await expect(html(page)).toHaveAttribute("lang", "en");
  expect(await page.evaluate(() => window.history.state?.luggage)).toBeUndefined();
});

test("words in a window of their own stay there, though the page that has opened it changes as well", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone has no windows");
  await page.goto(`${core.url}/chat/safari`);
  await russian(page).fill("Начато в странице");
  const opening = page.waitForEvent("popup");
  await page.getByRole("button", { name: "В отдельном окне" }).click();
  const own = await opening;
  await expect(russian(own)).toHaveValue("Начато в странице");
  await russian(own).fill("Начато в странице, продолжено в окне");
  core.putSettings({ language: "en" });
  await expect(english(own)).toHaveValue("Начато в странице, продолжено в окне", { timeout: 10_000 });
  await expect(html(page)).toHaveAttribute("lang", "en");
});
