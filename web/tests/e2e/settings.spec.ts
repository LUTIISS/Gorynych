import type { Page } from "@playwright/test";
import { places } from "../../src/settings/find.ts";
import { expect, isWide, test } from "./setup.ts";
import { commandKey, messageBox, setUp } from "./steps.ts";

const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const html = (page: Page) => page.locator("html");

test("the look changes with a press, and goes back with a word about it when the Mac does not take it", async ({
  page,
  core,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${core.url}/settings/look`);
  const look = section(page, "Вид");
  // The language, light or dark, and the size of the letters.
  await expect(look.getByRole("radio", { checked: true })).toHaveCount(3);
  await look.getByRole("radio", { name: "Тёмная" }).check();
  await expect(html(page)).toHaveAttribute("data-theme", "dark");
  await look.getByRole("radio", { name: "Крупнее" }).check();
  await expect.poll(() => core.state.settings).toEqual({ theme: "dark", text: "large" });
  const size = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.body).fontSize));

  core.failures.push({ request: "PATCH /api/settings", how: "refuse", problem: "Хранилище занято." });
  await look.getByRole("radio", { name: "Светлая" }).click();
  await expect(page.getByText("Настройка не сохранилась. Хранилище занято.")).toBeVisible();
  await expect(html(page)).toHaveAttribute("data-theme", "dark");
  await expect(look.getByRole("radio", { name: "Тёмная" })).toBeChecked();

  // The usual values are no settings at all, so a newer version may have better ones.
  await look.getByRole("radiogroup", { name: "Тема" }).getByRole("radio", { name: "Как в системе" }).check();
  await look.getByRole("radio", { name: "Обычный" }).check();
  await expect.poll(() => core.state.settings).toEqual({});
  await expect(html(page)).not.toHaveAttribute("data-theme");
  expect(await page.evaluate(() => Number.parseFloat(getComputedStyle(document.body).fontSize))).toBeLessThan(size);

  // Everything that is worn has a page of its own.
  await look.getByRole("link", { name: /^Гардероб/ }).click();
  await expect(page).toHaveURL(`${core.url}/settings/wardrobe`);
  await expect(page.getByRole("heading", { level: 1, name: "Гардероб" })).toBeVisible();
});

test("new chats begin with the chosen mode, and until then the agents decide by themselves", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  const mode = page.getByRole("combobox", { name: "Режим: Claude Основная" });
  await setUp(page, "Claude Основная");
  await expect(mode).toHaveText("Решает сам");
  await page.goto(`${core.url}/settings/chats`);
  await expect(section(page, "Чаты").getByRole("radio", { checked: true })).toHaveAccessibleName("Решает сам");
  await section(page, "Чаты").getByRole("radio", { name: "Только план" }).check();
  await expect.poll(() => core.state.settings).toEqual({ mode: "plan" });
  await page.goto(`${core.url}/new?project=gorynych`);
  await setUp(page, "Claude Основная");
  await expect(mode).toHaveText("Только план");
  await page.getByRole("checkbox", { name: "Antigravity Основная" }).check();
  await setUp(page, "Antigravity Основная");
  await expect(page.getByRole("combobox", { name: "Режим: Antigravity Основная" })).toHaveText("Только план");
  await page.getByRole("textbox", { name: "С чего начать" }).fill("Начни с плана");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(messageBox(page)).toBeVisible();
  const { members } = core.sent("POST /api/chats")[0]!.body as { members: { mode: string }[] };
  expect(members.map(({ mode }) => mode)).toEqual(["plan", "plan", "plan"]);
});

test("notices are chosen, and in the app it is said when macOS does not show them", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/notices`);
  const notices = section(page, "Уведомления");
  await expect(notices).toContainText("Их показывает приложение на Mac");
  await notices.getByRole("radio", { name: "Когда нужен я" }).check();
  await expect.poll(() => core.state.settings).toEqual({ notices: "asks" });

  core.app = { atLogin: false, notices: false };
  await page.reload();
  await expect(notices).toContainText("Разреши здесь: Системные настройки, Уведомления, Горыныч.");
  // The person allows them there and comes back.
  core.app.notices = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(notices).not.toContainText("Системные настройки");
});

test("the app opens with the Mac when the person wants it, and a browser says only which version it is", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/app`);
  const app = section(page, "Приложение");
  await expect(app).toContainText("Версия0.2.0");
  await expect(app.getByRole("switch")).toHaveCount(0);
  core.app = { atLogin: false, notices: true };
  await page.reload();
  const atLogin = page.getByRole("switch", { name: "Открывать при входе в систему" });
  await atLogin.click();
  await expect(atLogin).toBeChecked();
  expect(core.sent("PATCH /api/app")[0]!.body).toEqual({ atLogin: true });
  core.failures.push({ request: "PATCH /api/app", how: "refuse", problem: "macOS не дала." });
  await atLogin.click();
  await expect(page.getByText("Настройка не сохранилась. macOS не дала.")).toBeVisible();
  await expect(atLogin).toBeChecked();
});

test("a newer version of the app waits for a press, and a browser is not asked", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "the app is for the Mac");
  const app = section(page, "Приложение");
  const waits = page.getByRole("complementary").getByRole("button", { name: "Обновить" });
  await page.goto(`${core.url}/settings/app`);
  core.setUpdate({ version: "0.3.0" });
  await expect(app).not.toContainText("0.3.0");
  await expect(waits).toHaveCount(0);

  core.update = undefined;
  core.app = { atLogin: false };
  await page.reload();
  const looks = app.getByRole("switch", { name: "Искать новые версии" });
  await expect(looks).toBeChecked();
  await expect(app).toContainText("Раз в шесть часов спрашивает GitHub, нет ли версии новее");
  await looks.click();
  await expect(app).toContainText("Сам Горыныч не спрашивает.");
  await page.reload();
  await expect(looks).not.toBeChecked();
  await looks.click();
  await expect(looks).toBeChecked();
  core.setUpdate({ version: "0.3.0", problem: "Подпись не наша" });
  await expect(app).toContainText("Версия 0.3.0 не подошла. Подпись не наша");
  await expect(waits).toHaveCount(0);

  core.setUpdate({ version: "0.3.1" });
  await expect(app).toContainText("Версия 0.3.1 готова");
  core.failures.push({ request: "POST /api/app/update", how: "refuse", problem: "Приложение закрывается." });
  await app.getByRole("button", { name: "Обновить" }).click();
  await expect(page.getByText("Обновить не получилось. Приложение закрывается.")).toBeVisible();
  await waits.click();
  await expect.poll(() => core.sent("POST /api/app/update").length).toBe(2);

  // A page that comes later is told as well, also where the sidebar is only a strip of icons.
  await page.setViewportSize({ width: 820, height: 700 });
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("complementary").getByRole("button", { name: "Обновить до 0.3.1" }).click();
  await expect.poll(() => core.sent("POST /api/app/update").length).toBe(3);
});

test("a shortcut gets new keys, a taken one is told by its name, and the usual ones come back", async ({
  page,
  core,
  isMobile,
}) => {
  // A phone has no keys, but an iPad may have. The app is a Safari too, and there a button that is pressed gets no focus.
  if (isMobile) await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(`${core.url}/settings/keys`);
  const command = await commandKey(page);
  const keys = section(page, "Клавиши");
  await expect(page.getByRole("heading", { level: 1, name: "Клавиши" })).toBeInViewport();
  const search = keys.getByRole("button", { name: /^Найти:/ });
  await search.click();
  const waiting = keys.getByRole("button", { name: "Нажми клавиши" });
  await expect(waiting).toBeFocused();

  // While new keys are waited for, the old ones do nothing.
  await page.keyboard.press(`${command}+e`);
  await expect(keys).toContainText("уже занято: «Чат в архив».");
  await page.keyboard.press(`${command}+c`);
  await expect(keys).toContainText("уже занято: «Скопировать».");
  await page.keyboard.press("j");
  await expect(keys).toContainText("Нужна ещё клавиша Command, Option или Control");
  await page.keyboard.press(`${command}+Shift+f`);
  await expect(waiting).toHaveCount(0);
  await expect.poll(() => core.state.settings).toEqual({ keys: { search: "mod+shift+KeyF" } });
  await expect(search).toHaveAccessibleName(/^Найти: (⇧⌘F|Ctrl\+Shift\+F)\. Поменять$/);

  await page.keyboard.press(`${command}+k`);
  await expect(page.getByRole("dialog", { name: "Поиск" })).toHaveCount(0);
  await page.keyboard.press(`${command}+Shift+f`);
  await expect(page.getByRole("dialog", { name: "Поиск" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await search.click();
  await page.keyboard.press("Escape");
  await expect(waiting).toHaveCount(0);
  await expect(search).toHaveAccessibleName(/F/);
  await keys.getByRole("button", { name: "Вернуть обычные" }).click();
  await expect(search).toHaveAccessibleName(/^Найти: (⌘K|Ctrl\+K)\./);
  await expect.poll(() => core.state.settings).toEqual({});

  // The keys of the app's own menu are seen only there, and cannot be changed here.
  await expect(keys.getByText("Закрыть окно")).toHaveCount(0);
  core.app = { atLogin: false };
  await page.reload();
  await expect(keys.getByRole("list", { name: "Эти клавиши принадлежат меню приложения" }).getByRole("listitem")).toHaveCount(6);
});

const list = (page: Page) => page.getByRole("navigation", { name: "Разделы настроек" });
const title = (page: Page, name: string) => page.getByRole("main").getByRole("heading", { level: 1, name, exact: true });
const finder = (page: Page) => page.getByRole("main").getByLabel("Найти настройку").first();
const found = (page: Page) => page.getByRole("listbox", { name: "Найти настройку" }).getByRole("option");

test("on a phone the settings are a list that says how things are, and each leads to a page of its own", async ({ page, core, viewport }) => {
  test.skip(isWide(viewport?.width), "a wide screen shows both at once");
  core.state.settings = { theme: "dark", mode: "plan", notices: "asks" };
  await page.goto(`${core.url}/settings`);
  const row = (name: RegExp) => page.getByRole("main").getByRole("link", { name });
  await expect(row(/^Вид/)).toContainText("Тёмная");
  await expect(row(/^Чаты/)).toContainText("Только план");
  // Nobody presses keys on a phone.
  await expect(row(/^Клавиши/)).toHaveCount(0);

  await row(/^Вид/).click();
  await expect(page).toHaveURL(`${core.url}/settings/look`);
  await expect(title(page, "Вид")).toBeVisible();
  await page.getByRole("radio", { name: "Светлая" }).check();
  // The tabs of the phone stay, and this is still the one of the settings.
  await expect(page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "Настройки" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page).toHaveURL(`${core.url}/settings`);
  await expect(row(/^Вид/)).toContainText("Светлая");

  // A link and a reload lead to the page as well, and from there one comes to the list.
  await page.goto(`${core.url}/settings/roles`);
  await page.reload();
  await expect(title(page, "Роли")).toBeVisible();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page).toHaveURL(`${core.url}/settings`);
  // Places of their own come back here too.
  await row(/^Проекты/).click();
  await expect(page).toHaveURL(`${core.url}/projects`);
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(row(/^Проекты/)).toBeVisible();
});

test("on a wide screen the list stays beside the page, at every width a Mac and an iPad have", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a phone shows one of the two");
  for (const width of [834, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${core.url}/settings`);
    // There is always a page beside it, and the list says which.
    await expect(list(page).getByRole("link", { name: "Уведомления" })).toHaveAttribute("aria-current", "page");
    await expect(title(page, "Уведомления")).toBeVisible();
    await list(page).getByRole("link", { name: "Чаты" }).click();
    await expect(page).toHaveURL(`${core.url}/settings/chats`);
    await expect(title(page, "Чаты")).toBeVisible();
    await expect(list(page).getByRole("link", { name: "Чаты" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("link", { name: "Назад" })).toHaveCount(0);
  }
  // By a link to one that stands further down: it is in sight in the list as well.
  await page.setViewportSize({ width: 1280, height: 620 });
  await page.goto(`${core.url}/settings/app`);
  await expect(list(page).getByRole("link", { name: "Приложение" })).toBeInViewport({ ratio: 1 });
  await list(page).getByRole("link", { name: "Телефон и доступ" }).click();
  await expect(page.getByRole("complementary").getByRole("link", { name: "Телефон и доступ" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("complementary").getByRole("link", { name: "Настройки" })).not.toHaveAttribute("aria-current", "page");
  // Subscriptions are a place of their own, with more in it than settings.
  await list(page).getByRole("link", { name: "Подписки" }).click();
  await expect(page).toHaveURL(`${core.url}/accounts`);
});

test("links from the time when all of it was one page lead to the right one, together with their dialogs", async ({ page, core }) => {
  const old = {
    "/settings#voice": "/settings/voice",
    "/settings#bubbles": "/settings/replies",
    "/devices": "/settings/devices",
    "/wardrobe": "/settings/wardrobe",
    "/more": "/settings",
  };
  for (const [from, to] of Object.entries(old)) {
    await page.goto("about:blank");
    await page.goto(core.url + from);
    await expect(page, from).toHaveURL(core.url + to);
  }
  await page.goto(`${core.url}/settings?open=folders&for=all#context`);
  await expect(page).toHaveURL(`${core.url}/settings/context?open=folders&for=all`);
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a word of complaint finds the setting, and the page goes to its line and marks it for a moment", async ({ page, core, viewport, isMobile }) => {
  await page.goto(`${core.url}/settings`);
  await finder(page).fill("уведомления не приходят");
  await expect(found(page).first()).toContainText("Уведомления");
  // In the other language as well, whichever is spoken.
  await finder(page).fill("dark");
  await expect(found(page).first()).toContainText("Тема");
  await expect(found(page).first()).toContainText("Вид");
  await finder(page).fill("самолёт");
  await expect(page.getByText("Такой настройки нет")).toBeVisible();
  // One word too many does no harm.
  await finder(page).fill("автозапуск самолёта");
  await expect(found(page).first()).toContainText("Открывать при входе в систему");

  await finder(page).fill("выгрузить");
  if (isMobile) await found(page).first().click();
  else await finder(page).press("Enter");
  await expect(page).toHaveURL(`${core.url}/settings/copies#files`);
  const line = page.locator('[data-setting="files"]');
  await expect(line).toHaveAttribute("data-arrived", "");
  await expect(line).toBeInViewport({ ratio: 1 });
  await expect(line).not.toHaveAttribute("data-arrived", "");
  // What was looked for is still there: beside the page, or a step back.
  if (!isWide(viewport?.width)) await page.goBack();
  await expect(finder(page)).toHaveValue("выгрузить");
  await expect(found(page).first()).toBeVisible();
});

test("the desktop of the companion is found only where there is one: in a window of the app", async ({ page, core }) => {
  await page.goto(`${core.url}/settings`);
  await finder(page).fill("питомец");
  await expect(page.getByText("Такой настройки нет")).toBeVisible();
  core.app = { atLogin: false, notices: true };
  await page.reload();
  await finder(page).fill("питомец");
  await expect(found(page)).toHaveText([/^Спутник на рабочем столе/]);
});

test("every line that the search knows is on its page, and a link leads right to it", async ({ page, core }) => {
  core.app = { atLogin: false, notices: true };
  core.setOutside({ step: "open", address: "https://hq.example.com" });
  for (const { section, line } of places) {
    if (!line) continue;
    // Between two that differ only in the hash a browser loads nothing.
    await page.goto("about:blank");
    await page.goto(`${core.url}/settings/${section}#${line}`);
    await expect(page.locator(`[data-setting="${line}"]`), `${section}/${line}`).toHaveAttribute("data-arrived", "");
  }
});

test("the search of the app finds settings too", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "there it is the same list of hits, without the keys");
  await page.goto(`${core.url}/chat/safari`);
  await page.keyboard.press(`${await commandKey(page)}+k`);
  const search = page.getByRole("dialog", { name: "Поиск" });
  await search.getByRole("combobox").fill("шрифт");
  const hits = search.getByRole("group", { name: "Настройки" }).getByRole("option");
  await expect(hits).toHaveText([/^Размер текста/]);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${core.url}/settings/look#text`);
  await expect(page.locator('[data-setting="text"]')).toBeInViewport();
});

test("a line that comes only with an answer of the Mac is reached when it is there", async ({ page, core }) => {
  const letGo = core.hold("GET /api/health");
  await page.goto(`${core.url}/settings/state#programs`);
  // The sidebar and the settings themselves may still be on their way, and say the same.
  await expect(page.getByRole("region", { name: "Состояние", exact: true }).getByRole("status", { name: "Загружаю" })).toBeVisible();
  // Longer than a line stays marked.
  await page.waitForTimeout(2500);
  letGo();
  const line = page.locator('[data-setting="programs"]');
  await expect(line).toHaveAttribute("data-arrived", "");
  await expect(line).toBeInViewport();
});

test("a line that a link leads to stays in sight while what stands above it is still coming", async ({ page, core }) => {
  const { width } = page.viewportSize()!;
  const letGo = core.hold("GET /api/copies");
  await page.setViewportSize({ width, height: 420 });
  await page.goto(`${core.url}/settings/copies#files`);
  const line = page.locator('[data-setting="files"]');
  await expect(line).toBeInViewport({ ratio: 1 });
  letGo();
  await expect(page.getByRole("button", { name: "Сделать копию" })).toBeAttached();
  await page.waitForTimeout(300);
  await expect(line).toBeInViewport({ ratio: 1 });
  // Until the person goes somewhere else by themselves.
  const view = page.locator("[data-section]").locator("..");
  await view.evaluate((view) => {
    view.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    view.scrollTo(0, 0);
  });
  await page.setViewportSize({ width: width - 40, height: 420 });
  await page.waitForTimeout(200);
  expect(await view.evaluate((view) => view.scrollTop)).toBe(0);
});

test("what does not work until somebody does something about it stands over all sections", async ({ page, core }) => {
  await page.goto(`${core.url}/settings`);
  const needs = page.getByRole("list", { name: "Нужно внимание" });
  await expect(needs.getByRole("listitem")).toHaveText(["Codex Вторая: нужен вход"]);
  core.setOutside({ step: "broken", problem: "the relay is gone" });
  await expect(needs.getByRole("listitem")).toHaveCount(2);
  await needs.getByRole("link", { name: "Доступ снаружи прервался" }).click();
  await expect(page).toHaveURL(`${core.url}/settings/devices`);
  // With nothing to do there is nothing to see.
  core.setOutside({ step: "open", address: "https://hq.example.com" });
  core.setAccount("codex/Вторая", { status: "ready" });
  await page.goto(`${core.url}/settings`);
  await expect(finder(page)).toBeVisible();
  await expect(needs).toHaveCount(0);
});

test("what was allowed for good can be taken back, and without it there is no list", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/settings/bounds`);
  await expect(section(page, "Границы и разрешения").getByRole("radio").first()).toBeVisible();
  const allowed = section(page, "Границы и разрешения").getByRole("list", { name: "Не спрашивать об этом" });
  await expect(allowed).toHaveCount(0);
  // Allowed from a chat, maybe on another device, it is there at once.
  core.state.settings = { allowed: ["figma/use_figma", "linear/create_issue"] };
  core.push({ type: "settings", settings: core.state.settings, language: "ru" });
  await expect(allowed.getByRole("listitem")).toHaveText([/^figma: use_figma/, /^linear: create_issue/]);
  const remove = (name: string) => allowed.getByRole("button", { name: `Убрать ${name}` });

  // The Mac does not take it, and it is still allowed.
  core.failures.push({ request: "PATCH /api/settings", how: "refuse", problem: "Диск занят" });
  await remove("figma: use_figma").click();
  await expect(page.getByText("Настройка не сохранилась. Диск занят")).toBeVisible();
  await expect(remove("figma: use_figma")).toBeVisible();

  if (isMobile) await remove("figma: use_figma").click();
  else await remove("figma: use_figma").press("Enter");
  await expect(remove("figma: use_figma")).toHaveCount(0);
  await expect.poll(() => core.state.settings.allowed).toEqual(["linear/create_issue"]);
  if (isMobile) await remove("linear: create_issue").click();
  else {
    await expect(remove("linear: create_issue")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(section(page, "Границы и разрешения")).toBeFocused();
  }
  await expect(allowed).toHaveCount(0);
  await expect.poll(() => core.state.settings.allowed).toBeUndefined();
});
