import type { Page } from "@playwright/test";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, commandKey, messageBox, setUp } from "./steps.ts";

const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const html = (page: Page) => page.locator("html");

test("the look changes with a press, and goes back with a word about it when the Mac does not take it", async ({
  page,
  core,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${core.url}/settings`);
  const look = section(page, "Вид");
  // Language, light, palette, size, icon and companion.
  await expect(look.getByRole("radio", { checked: true })).toHaveCount(6);
  await look.getByRole("radio", { name: "Тёмная" }).check();
  await expect(html(page)).toHaveAttribute("data-theme", "dark");
  await look.getByRole("radio", { name: "Песок" }).check();
  await expect(html(page)).toHaveAttribute("data-palette", "sand");
  await look.getByRole("radio", { name: "Крупнее" }).check();
  await expect.poll(() => core.state.settings).toEqual({ theme: "dark", palette: "sand", text: "large" });
  const size = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.body).fontSize));

  // Every picture has the colours of its own palette, whatever the page has.
  const pictures = await look
    .locator("[data-palette]")
    .evaluateAll((all) => all.map((one) => getComputedStyle(one).backgroundColor));
  // The palettes and the themes of the library: no two of them have the same ground.
  expect(pictures.length).toBeGreaterThan(4);
  expect(new Set(pictures).size).toBe(pictures.length);
  expect(pictures[2]).toBe(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));

  core.failures.push({ request: "PATCH /api/settings", how: "refuse", problem: "Хранилище занято." });
  await look.getByRole("radio", { name: "Ночь" }).click();
  await expect(page.getByText("Настройка не сохранилась. Хранилище занято.")).toBeVisible();
  await expect(html(page)).toHaveAttribute("data-palette", "sand");
  await expect(look.getByRole("radio", { name: "Песок" })).toBeChecked();

  // The usual values are no settings at all, so a newer version may have better ones.
  await look.getByRole("radiogroup", { name: "Тема" }).getByRole("radio", { name: "Как в системе" }).check();
  await look.getByRole("radio", { name: "Графит" }).check();
  await look.getByRole("radio", { name: "Обычный" }).check();
  await expect.poll(() => core.state.settings).toEqual({});
  await expect(html(page)).not.toHaveAttribute("data-palette");
  expect(await page.evaluate(() => Number.parseFloat(getComputedStyle(document.body).fontSize))).toBeLessThan(size);
});

test("new chats begin with the chosen mode, and until then the agents decide by themselves", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  const mode = page.getByRole("combobox", { name: "Режим: Claude Основная" });
  await setUp(page, "Claude Основная");
  await expect(mode).toHaveText("Решает сам");
  await page.goto(`${core.url}/settings`);
  await expect(section(page, "Новые чаты").getByRole("radio", { checked: true })).toHaveAccessibleName("Решает сам");
  await section(page, "Новые чаты").getByRole("radio", { name: "Только план" }).check();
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
  await page.goto(`${core.url}/settings`);
  const notices = section(page, "Уведомления");
  await expect(notices).toContainText("Их показывает приложение на Mac");
  await notices.getByRole("radio", { name: "Когда нужен я" }).check();
  await expect.poll(() => core.state.settings).toEqual({ notices: "asks" });
  await expect(section(page, "Приложение")).toContainText("Версия0.2.0");
  await expect(section(page, "Приложение").getByRole("switch")).toHaveCount(0);

  core.app = { atLogin: false, notices: false };
  await page.reload();
  await expect(notices).toContainText("Разреши здесь: Системные настройки, Уведомления, Горыныч.");
  // The person allows them there and comes back.
  core.app.notices = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(notices).not.toContainText("Системные настройки");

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
  await page.goto(`${core.url}/settings#app`);
  core.setUpdate({ version: "0.3.0" });
  await expect(app).not.toContainText("0.3.0");
  await expect(waits).toHaveCount(0);

  core.update = undefined;
  core.app = { atLogin: false };
  await page.reload();
  await expect(app).toContainText("Новую версию Горыныч найдёт сам и предложит здесь.");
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
  await page.goto(`${core.url}/settings#keys`);
  const command = await commandKey(page);
  const keys = section(page, "Клавиши");
  await expect(keys.getByRole("heading")).toBeInViewport();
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
  await expect(keys.getByRole("list", { name: "Эти клавиши принадлежат меню приложения" }).getByRole("listitem")).toHaveCount(4);
});

test("a section that a link leads to stays in sight while the lists above it are still coming", async ({ page, core }) => {
  const letGo = core.hold("GET /api/stream");
  await page.goto(`${core.url}/settings#notices`);
  const heading = section(page, "Уведомления").getByRole("heading");
  await expect(heading).toBeInViewport();
  const { y } = await boxOf(heading);
  letGo();
  await expect(page.getByRole("list", { name: "Роли" }).getByRole("listitem")).toHaveCount(4);
  await page.waitForTimeout(300);
  expect((await boxOf(heading)).y).toBeCloseTo(y, 0);
  // Until the person goes somewhere else by themselves.
  await page.getByRole("main").locator(".scroller").evaluate((view) => {
    view.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    view.scrollTo(0, 0);
  });
  core.state.roles.push({ id: "critic", name: "Критик", words: "Спорь." });
  core.push({ type: "roles", roles: core.state.roles });
  await expect(page.getByRole("list", { name: "Роли" }).getByRole("listitem")).toHaveCount(5);
  await page.waitForTimeout(200);
  await expect(section(page, "Вид").getByRole("heading")).toBeInViewport();
});

test("a section that has no room on a narrow screen is found when the screen gets wider", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "with a mouse the keys are always there");
  await page.goto(`${core.url}/settings#keys`);
  const heading = section(page, "Клавиши").getByRole("heading");
  await expect(section(page, "Вид")).toBeVisible();
  await expect(heading).toBeHidden();
  // An iPad leaves the split view.
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(heading).toBeInViewport();
});

test("the settings have a list of their sections on a wide screen, and lead to the other pages on a phone", async ({
  page,
  core,
  viewport,
}) => {
  await page.goto(`${core.url}/settings`);
  if (isWide(viewport?.width)) {
    const list = page.getByRole("navigation", { name: "Разделы настроек" });
    await list.getByRole("link", { name: "Уведомления" }).click();
    await expect(section(page, "Уведомления").getByRole("heading")).toBeInViewport();
    await expect(list.getByRole("link", { name: "Уведомления" })).toHaveAttribute("aria-current", "true");
    await expect(page).toHaveURL(`${core.url}/settings#notices`);
    await list.getByRole("link", { name: "Подписки" }).click();
    await expect(page).toHaveURL(`${core.url}/accounts`);
    return;
  }
  // Nobody presses keys on a phone.
  await expect(section(page, "Клавиши")).toBeHidden();
  await page.getByRole("main").getByRole("link", { name: /Проекты/ }).click();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page).toHaveURL(`${core.url}/settings`);
  // Where this page was before.
  await page.goto(`${core.url}/more`);
  await expect(page).toHaveURL(`${core.url}/settings`);
});

test("what was allowed for good can be taken back, and without it there is no list", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/settings`);
  await expect(page.getByRole("region", { name: "Новые чаты" }).getByRole("radio", { checked: true })).toBeVisible();
  const allowed = page.getByRole("region", { name: "Новые чаты" }).getByRole("list", { name: "Не спрашивать об этом" });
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
    await expect(page.getByRole("heading", { name: "Новые чаты" })).toBeFocused();
  }
  await expect(allowed).toHaveCount(0);
  await expect.poll(() => core.state.settings.allowed).toBeUndefined();
});
