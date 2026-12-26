import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { fromLibrary, manyBooks } from "../mock/from-library.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, chip, chips, commandKey, filter, filterOption, messageBox, openFilters } from "./steps.ts";

const copy = "yours:ux-copy";
const critique = "yours:design-critique";
const main = (page: Page) => page.getByRole("main");
const list = (page: Page) => main(page).getByRole("list", { name: "Скиллы" });
const rows = (page: Page) => list(page).getByRole("link");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });
const names = (page: Page) => rows(page).evaluateAll((all) => all.map((one) => (one as HTMLElement).innerText.split("\n")[0]));
const field = (page: Page, name: string) => main(page).getByRole("textbox", { name, exact: true });
const button = (page: Page, name: string) => main(page).getByRole("button", { name, exact: true });
/** Gone only when the Mac has written it: until then it says so. */
const save = (page: Page) => main(page).getByRole("button", { name: /^(Сохранить|Сохраняю)$/ });
const notice = (page: Page, words: string) => page.locator("[data-notices]").filter({ hasText: words });
const address = (id: string) => `/skills/${encodeURIComponent(id).replaceAll(".", "%2E")}`;
/** Every version of the open skill, wherever it is shown. */
const versions = (page: Page) => main(page).locator("ol").getByRole("link");
const written = (core: MockCore, id: string) => core.sent(`PUT /api/library/${id}`).map(({ body }) => body);

/** The history stands beside the text, or has a screen of its own. */
async function history(page: Page) {
  const door = main(page).getByRole("link", { name: /^История/ });
  // This part of the page comes a moment after the first screen.
  await expect(door.or(versions(page).first())).toBeVisible();
  if (await door.isVisible()) await door.click();
  await expect(versions(page).first()).toBeVisible();
}

test.use({ viewport: async ({ viewport }, use) => use(isWide(viewport?.width) ? { width: 1440, height: 900 } : viewport) });
test.beforeEach(({ core }) => fromLibrary(core));

test("every skill says what it is for, whose it is, who knows it, and how much has happened to it", async ({ page, core }) => {
  await page.goto(`${core.url}/skills`);
  await expect(rows(page)).toHaveCount(10);
  const first = row(page, "ux-copy");
  await expect(first).toContainText("Написать или проверить тексты интерфейса");
  await expect(first).toContainText("Мои");
  await expect(first).toContainText("4 версии");
  // Before three at night that was yesterday.
  await expect(first).toContainText(/3 ч|вчера/);
  await expect(first).toHaveAccessibleName(/Claude, Codex, Antigravity/);
  await expect(row(page, "walk")).toContainText("gorynych");
  await expect(row(page, "walk")).toHaveAccessibleName(/Claude$/);
  await expect(row(page, "goal")).toContainText("команда");
  await expect(row(page, "design-critique")).toContainText("разошлись");
  // What was deleted is not among them.
  await expect(row(page, "old-board")).toHaveCount(0);
});

test("the list is narrowed by words, program, place and state, and keeps its order on every device", async ({ page, core }) => {
  await page.goto(`${core.url}/skills`);
  await main(page).getByRole("searchbox").fill("текст");
  await expect.poll(() => names(page)).toEqual(["plain-russian", "ux-copy"]);
  await main(page).getByRole("searchbox").fill("ракета");
  await expect(main(page).getByRole("heading", { name: "Ничего не подошло" })).toBeVisible();
  await button(page, "Сбросить").click();
  await expect(rows(page)).toHaveCount(10);

  await filter(page, "gorynych");
  await expect.poll(() => names(page)).toEqual(["walk"]);
  await chip(page, "gorynych").click();
  await expect(rows(page)).toHaveCount(10);
  await filter(page, "Codex");
  await expect(row(page, "goal")).toHaveCount(0);
  await filter(page, "Разошлись");
  await expect.poll(() => names(page)).toEqual(["design-critique"]);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ program: "codex", kind: "apart" });
  await page.reload();
  await expect.poll(() => names(page)).toEqual(["design-critique"]);
  await expect(chips(page)).toHaveText(["Разошлись", "Codex"]);
  await expect(main(page).getByRole("status").filter({ hasText: "1 скилл" })).toBeAttached();
  // From three on, one press takes away all.
  await filter(page, "Мои");
  await expect(chips(page)).toHaveText(["Разошлись", "Codex", "Мои", "Сбросить"]);
  await button(page, "Сбросить").click();
  await expect(rows(page)).toHaveCount(10);
  await expect(chips(page)).toHaveCount(0);
  await filter(page, "Удалённые");
  await expect.poll(() => names(page)).toEqual(["old-board"]);
  // Another press on it takes it back as well.
  await filter(page, "Удалённые");
  await expect(rows(page)).toHaveCount(10);
  // An order hides nothing, so nothing is said about it.
  await filter(page, "По изменению");
  await expect.poll(async () => (await names(page)).slice(0, 3)).toEqual(["ux-copy", "design-critique", "walk"]);
  await expect(chips(page)).toHaveCount(0);
  await expect.poll(() => core.state.settings).toEqual({ skillsOrder: "change" });
});

test("a skill is read as it is meant, with what lies beside it", async ({ page, core }) => {
  await page.goto(`${core.url}/skills`);
  await row(page, "ux-copy").click();
  await expect(page).toHaveURL(core.url + address(copy));
  await expect(page.getByRole("heading", { level: 1, name: "ux-copy" })).toBeVisible();
  await expect(main(page).getByRole("heading", { name: "Когда браться" })).toBeVisible();
  await expect(main(page).getByRole("table")).toBeVisible();
  await expect(main(page).getByText("allowed-tools")).toHaveCount(0);
  // A long description is whole only when somebody wants it.
  const words = main(page).getByText("Написать или проверить тексты интерфейса").last();
  const short = (await boxOf(words)).height;
  await button(page, "Целиком").click();
  expect((await boxOf(words)).height).toBeGreaterThan(short * 1.9);
  await button(page, "Короче").click();
  expect((await boxOf(words)).height).toBe(short);
  await button(page, "Ещё 2 файла").click();
  await expect(main(page).getByText("references/voice.md")).toBeVisible();
  await page.reload();
  await expect(main(page).getByRole("heading", { name: "Когда браться" })).toBeVisible();
  // A short one is there at once, with nothing to open.
  await page.goto(core.url + address("yours:tidy"));
  await expect(main(page).getByText("Прибраться в коде рядом").last()).toBeVisible();
  await expect(button(page, "Целиком")).toHaveCount(0);
});

test("a skill is corrected in fields of its own, and nothing else in the file moves", async ({ page, core }) => {
  const before = core.books.textOf(copy);
  await page.goto(core.url + address(copy));
  await button(page, "Править").click();
  await expect(field(page, "Имя")).toHaveValue("ux-copy");
  await expect(field(page, "Когда его брать")).toHaveValue(/^Написать или проверить/);
  // Nothing is written yet, so there is nothing to save. The same goes for a letter that was typed and taken back.
  await expect(save(page)).toHaveCount(0);
  await field(page, "Когда его брать").press("End");
  await field(page, "Когда его брать").press("x");
  await expect(save(page)).toBeVisible();
  await field(page, "Когда его брать").press("Backspace");
  await expect(save(page)).toHaveCount(0);
  await field(page, "Когда его брать").fill("Тексты: кнопки и ошибки");
  const body = field(page, "Текст для агента");
  await body.fill((await body.inputValue()).replace("# Тексты интерфейса", "# Тексты"));
  await field(page, "Что поменялось, если хочешь сказать").fill("Короче");
  await save(page).click();
  await expect(save(page)).toHaveCount(0);
  const text = before
    .replace(/^description: .*$/m, 'description: "Тексты: кнопки и ошибки"')
    .replace("# Тексты интерфейса", "# Тексты");
  expect(written(core, copy)).toEqual([{ text, was: "4", note: "Короче" }]);
  expect(core.books.textOf(copy, 1)).toBe(text);

  await button(page, "Читать").click();
  await expect(main(page).getByRole("heading", { name: "Тексты", exact: true })).toBeVisible();
  await expect(main(page).getByText("Тексты: кнопки и ошибки").last()).toBeVisible();
  await history(page);
  await expect(versions(page)).toHaveCount(5);
  await expect(versions(page).first()).toContainText("Ты");
  await expect(versions(page).first()).toContainText("Короче");
});

test("the rest of the head can be written as well, and Command+S saves", async ({ page, core }) => {
  await page.goto(core.url + address(copy));
  await button(page, "Править").click();
  await button(page, "Ещё в шапке: license, allowed-tools").click();
  const head = field(page, "Вся шапка");
  await head.fill((await head.inputValue()).replace("Read, Grep", "Read"));
  await page.keyboard.press(`${await commandKey(page)}+s`);
  await expect.poll(() => written(core, copy).length).toBe(1);
  expect(written(core, copy)[0].text).toContain("\nallowed-tools: Read\n---\n");
  await expect(save(page)).toHaveCount(0);
  // Pressed once more there is nothing to be saved, and the browser does not offer to keep the page as a file either.
  await page.evaluate(() =>
    window.addEventListener("keydown", (event) => {
      document.body.dataset.pressed = `${event.code} ${event.defaultPrevented}`;
    }),
  );
  await page.keyboard.press(`${await commandKey(page)}+s`);
  await expect(page.locator("body")).toHaveAttribute("data-pressed", "KeyS true");
  await page.waitForTimeout(100);
  expect(written(core, copy)).toHaveLength(1);
});

test("what is not saved stays while one walks around, and whoever leaves the library hears of it", async ({ page, core, isMobile }) => {
  await page.goto(core.url + address(copy));
  await button(page, "Править").click();
  await field(page, "Имя").fill("ux-words");
  await expect(save(page)).toBeVisible();
  if (isMobile) await page.getByRole("link", { name: "Назад" }).click();
  await expect(row(page, "ux-copy")).toHaveAccessibleName(/не сохранено/);
  await row(page, "tidy").click();
  await expect(page.getByRole("heading", { level: 1, name: "tidy" })).toBeVisible();
  await expect(save(page)).toHaveCount(0);
  await page.goBack();
  if (isMobile) await row(page, "ux-copy").click();
  await expect(save(page)).toBeVisible();

  await page.evaluate(() => window.history.pushState(null, "", "/accounts"));
  await expect(page.getByRole("heading", { level: 1, name: "Подписки" })).toBeVisible();
  await expect(notice(page, "Не сохранено: «ux-copy»")).toBeVisible();
  await page.getByRole("button", { name: "Вернуться" }).click();
  await button(page, "Править").click();
  await expect(field(page, "Имя")).toHaveValue("ux-words");

  // Put away by mistake, it comes back with a press.
  await button(page, "Отменить правки").click();
  await expect(field(page, "Имя")).toHaveValue("ux-copy");
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(field(page, "Имя")).toHaveValue("ux-words");
  expect(written(core, copy)).toEqual([]);
});

test("closing the page with something unsaved asks first, and without it does not", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "iOS asks nothing when a page is closed");
  const asked: string[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.type());
    void dialog.dismiss();
  });
  await page.goto(core.url + address(copy));
  await button(page, "Править").click();
  await field(page, "Имя").fill("ux-words");
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  await button(page, "Отменить правки").click();
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => page.isClosed()).toBe(true);
  expect(asked).toHaveLength(1);
});

test("an agent that changes the skill meanwhile moves nothing under the hands, and both texts are shown when asked for", async ({ page, core }) => {
  await page.goto(core.url + address(copy));
  await button(page, "Править").click();
  const body = field(page, "Текст для агента");
  await body.fill((await body.inputValue()).replace("Одна мысль в одной фразе", "Мысль на фразу"));
  await body.focus();
  const before = (await boxOf(body)).y;
  core.books.write(copy, { "SKILL.md": core.books.textOf(copy).replace("Начни с того,", "Начинай с того,") });
  await expect(main(page).getByText("Пока шла правка, скилл изменился")).toBeVisible();
  expect((await boxOf(body)).y).toBe(before);
  await expect(body).toBeFocused();
  await expect(save(page)).toHaveCount(0);

  await button(page, "Посмотреть").click();
  const both = main(page).getByRole("region", { name: "Пока шла правка, скилл изменился" });
  await expect(both.locator("del")).toContainText(["Начинай с того", "Одна мысль в одной фразе"]);
  await expect(both.locator("ins")).toContainText(["Начни с того", "Мысль на фразу"]);
  await button(page, "Назад к правке").click();
  await expect(body).toHaveValue(/Мысль на фразу/);
  await button(page, "Посмотреть").click();

  await button(page, "Взять тот").click();
  await expect(body).toHaveValue(/Начинай с того[\s\S]*Одна мысль в одной фразе/);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await button(page, "Посмотреть").click();
  await button(page, "Сохранить мой").click();
  await expect(both).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  expect(written(core, copy)).toHaveLength(1);
  expect(written(core, copy)[0].was).toBe(core.books.books[0]!.versions.at(-2)!.id);
  expect(core.books.textOf(copy)).toContain("Начни с того");
  // The next time it is told again, and nothing takes the place of the text by itself.
  await body.press("End");
  await body.press("x");
  core.books.write(copy, { "SKILL.md": `${core.books.textOf(copy)}\nЕщё раз.\n` });
  await expect(button(page, "Посмотреть")).toBeVisible();
  await expect(body).toBeFocused();
  // Nothing is lost: what the agent has written is in the history.
  await history(page);
  await expect(versions(page)).toContainText(["Снаружи", "Ты", "Снаружи"]);
});

test("saving over what nobody has seen yet is refused, and leads to both texts", async ({ page, core }) => {
  await page.goto(core.url + address(copy));
  await button(page, "Править").click();
  await field(page, "Имя").fill("ux-words");
  core.books.writeUnseen(copy, { "SKILL.md": core.books.textOf(copy).replace("Начни с того,", "Начинай с того,") });
  await save(page).click();
  await expect(main(page).getByRole("region", { name: "Пока шла правка, скилл изменился" })).toBeVisible();
  expect(core.books.textOf(copy)).toContain("name: ux-copy");
  await expect(main(page).getByRole("alert")).toHaveCount(0);

  // Any other refusal is told in words, and the text stays.
  await button(page, "Взять тот").click();
  await field(page, "Имя").fill("other");
  core.failures.push({ request: "PUT /api/library", how: "refuse", problem: "Не записалось: нет места на диске" });
  await save(page).click();
  await expect(main(page).getByRole("alert")).toHaveText("Не записалось: нет места на диске");
  await expect(field(page, "Имя")).toHaveValue("other");
});

test("what an agent writes appears by itself in the text, the history and the list", async ({ page, core, isMobile }) => {
  await page.clock.install();
  await page.goto(core.url + address(copy));
  await expect(main(page).getByRole("heading", { name: "Когда браться" })).toBeVisible();
  // The clock stands still but for a few frames, so the page does not look by itself. It has to hear of it.
  await page.clock.pauseAt(Date.now() + 60_000);
  const rename = (from: string, to: string) => ({ "SKILL.md": core.books.textOf(copy).replace(`## ${from}`, `## ${to}`) });
  core.books.write(copy, rename("Когда браться", "Когда он нужен"));
  await expect(async () => {
    await page.clock.runFor(50);
    await expect(main(page).getByRole("heading", { name: "Когда он нужен" })).toBeVisible({ timeout: 150 });
  }).toPass({ timeout: 6_000 });
  if (!isMobile) await expect(row(page, "ux-copy")).toContainText("5 версий");
  await history(page);
  await expect(versions(page)).toHaveCount(5);
  await expect(versions(page).first()).toContainText("Снаружи");

  // The Mac looks at the folders only when it is asked. So the page asks, again and again.
  core.books.writeUnseen(copy, rename("Когда он нужен", "Когда звать"));
  await page.clock.runFor(6_000);
  await expect(versions(page)).toHaveCount(6);
});

test("a version shows what was changed in it, with the new words marked, and comes back without a question", async ({ page, core, isMobile }) => {
  await page.goto(core.url + address(copy));
  await history(page);
  await expect(versions(page).nth(1)).toContainText("+3");
  await versions(page).nth(1).click();
  await expect(page).toHaveURL(`${core.url}${address(copy)}/history/3`);
  const text = main(page).getByRole("region", { name: "Что изменилось в SKILL.md" });
  await expect(text.locator("ins")).toHaveText(["- текст не помещается;", /восклицательных знаков и многоточий/]);
  await expect(text.locator("ins mark")).toHaveText([" и многоточий"]);
  await expect(main(page).getByRole("region", { name: "Что изменилось в references/voice.md" }).locator("del")).toHaveText(["На ты, без канцелярита."]);

  await button(page, "Вернуть эту версию").click();
  await expect(main(page).getByRole("heading", { name: "Чего не делать" })).toBeVisible();
  await expect(notice(page, "Вернулась версия")).toBeVisible();
  await expect(page).toHaveURL(core.url + address(copy));
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(main(page).getByRole("heading", { name: "Чего избегать" })).toBeVisible();
  // That is seen, and needs no words.
  await expect(notice(page, "Вернулась версия")).toHaveCount(0);
  await history(page);
  await expect(versions(page)).toHaveCount(6);
  await expect(versions(page).first()).toContainText("Вернулась версия");

  // The one that is there now has nothing to come back from.
  await versions(page).first().click();
  await expect(main(page).getByText("Так скилл выглядит сейчас.")).toBeVisible();
  await expect(button(page, "Вернуть эту версию")).toHaveCount(0);
  if (!isMobile) return;
  // Each is a screen of its own, and the way back leads through them.
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "История" })).toBeVisible();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ux-copy" })).toBeVisible();
});

test("what lies beside the text of a skill can be read, and follows when somebody changes it", async ({ page, core }) => {
  await page.goto(core.url + address(copy));
  await button(page, "Ещё 2 файла").click();
  const beside = (path: string) => main(page).getByRole("button", { name: new RegExp(`^${path}`) });
  await beside("references/voice.md").click();
  await expect(main(page).getByRole("heading", { name: "Голос" })).toBeVisible();
  await expect(main(page).getByText("На ты, просто.")).toBeVisible();
  await beside("logo.png").click();
  await expect(main(page).getByText("Не текст, показать нечего.")).toBeVisible();
  core.books.write(copy, { "references/voice.md": "# Голос\n\nНа вы и подробно.\n" });
  await expect(main(page).getByText("На вы и подробно.")).toBeVisible();
  await expect(main(page).getByText("На ты, просто.")).toHaveCount(0);
  await beside("references/voice.md").click();
  await expect(main(page).getByText("На вы и подробно.")).toHaveCount(0);

  // Of a program one sees its lines, from the copy that is shown, and a long one is not poured onto the page.
  await page.goto(core.url + address(critique));
  await button(page, "Ещё 1 файл").click();
  core.failures.push({ request: "/file", how: "refuse", problem: "Папка не читается" });
  await beside("scripts/shots.sh").click();
  await expect(main(page).getByRole("alert")).toContainText("Папка не читается");
  await button(page, "Повторить").click();
  await expect(main(page).getByRole("region", { name: "sh" })).toHaveText("#!/bin/sh");
  await main(page).getByRole("radio", { name: "Codex и Antigravity" }).check();
  await button(page, "Ещё 1 файл").click();
  await beside("scripts/shots.sh").click();
  await expect(main(page).getByRole("region", { name: "sh" })).toContainText("echo снимки");
  core.books.write(critique, { "scripts/shots.sh": "echo\n".repeat(80_000) }, { place: "/Users/me/.agents/skills/design-critique" });
  await expect(main(page).getByText("Это начало файла, целиком он слишком большой.")).toBeVisible();
});

test("files of one size with something else in them are told apart", async ({ page, core }) => {
  const files = { "SKILL.md": core.books.textOf(critique, 0), "scripts/shots.sh": "#!/bin/zh\n" };
  core.books.write(critique, files, { place: "/Users/me/.agents/skills/design-critique" });
  await page.goto(core.url + address(critique));
  await button(page, "Чем отличаются").click();
  const apart = main(page).getByRole("region", { name: "Копии разошлись" });
  await expect(apart).toContainText("Текст одинаковый, отличаются другие файлы.");
  await expect(apart.getByRole("listitem")).toHaveText(/scripts\/shots\.sh\s*другой/);
});

test("copies that have gone apart are compared, corrected each by itself, and made one again", async ({ page, core }) => {
  await page.goto(core.url + address(critique));
  const apart = main(page).getByRole("region", { name: "Копии разошлись" });
  await expect(apart).toContainText("У Claude один текст, у Codex и Antigravity другой.");
  // Until the other copy is here, the text of the first one does not stand under its name.
  const goOn = core.hold("place=");
  await apart.getByRole("radio", { name: "Codex и Antigravity" }).check();
  await expect(main(page).getByText("Потом назови три главных места, где человек запнётся.")).toHaveCount(0);
  await expect(button(page, "Сделать везде такой")).toBeDisabled();
  core.failures.push({ request: "library/yours%3Adesign-critique", how: "refuse", problem: "Папка не читается" });
  goOn();
  await expect(main(page).getByRole("alert")).toContainText("Папка не читается");
  await button(page, "Повторить").click();
  await expect(main(page).getByText("Потом назови пять мест, где человек запнётся.").last()).toBeVisible();
  await apart.getByRole("radio", { name: "Claude" }).check();
  await expect(main(page).getByText("Потом назови три главных места, где человек запнётся.")).toBeVisible();
  await button(page, "Чем отличаются").click();
  await expect(apart.locator("del")).toHaveText(["Потом назови пять мест, где человек запнётся."]);
  await expect(apart.locator("ins mark")).toHaveText(["три главных места"]);
  await expect(apart).toContainText("scripts/shots.sh");
  await apart.getByRole("radio", { name: "Codex и Antigravity" }).check();
  await expect(main(page).getByText("Потом назови пять мест, где человек запнётся.").last()).toBeVisible();
  await expect(apart.locator("ins")).toHaveText(["Потом назови пять мест, где человек запнётся."]);

  await button(page, "Править").click();
  const body = field(page, "Текст для агента");
  await body.fill((await body.inputValue()).replace("пять мест", "шесть мест"));
  // Until it is saved nobody knows which text is meant.
  await expect(button(page, "Сделать везде такой")).toBeDisabled();
  await save(page).click();
  await expect(save(page)).toHaveCount(0);
  expect(written(core, critique)[0].place).toBe("/Users/me/.agents/skills/design-critique");
  expect(core.books.textOf(critique, 0)).toContain("три главных места");

  await button(page, "Сделать везде такой").click();
  await expect(apart).toHaveCount(0);
  await expect(notice(page, "Теперь везде один текст")).toBeVisible();
  expect(core.books.textOf(critique, 0)).toContain("шесть мест");
  await button(page, "Читать").click();
  await expect(main(page).getByText("Потом назови шесть мест, где человек запнётся.")).toBeVisible();
});

test("three switches say who knows a skill, and a refusal is told in its own words", async ({ page, core }) => {
  await page.goto(core.url + address(copy));
  const codex = main(page).getByRole("switch", { name: "Codex" });
  await expect(codex).toHaveAttribute("aria-checked", "true");
  await codex.click();
  await expect(codex).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => core.sent(`PUT /api/library/${copy}/programs`)[0]?.body).toEqual({ programs: ["claude", "antigravity"] });
  core.books.isShared = true;
  await main(page).getByRole("switch", { name: "Claude" }).click();
  await expect(main(page).getByRole("alert")).toContainText("выдать скилл только одной нельзя");
  await expect(main(page).getByRole("switch", { name: "Claude" })).toHaveAttribute("aria-checked", "true");

  // Those of a project lie where the project has them, and a command is known to its own program alone.
  await page.goto(core.url + address("gorynych:walk"));
  await expect(main(page).getByText("Лежит в проекте gorynych")).toBeVisible();
  await expect(main(page).getByRole("switch")).toHaveCount(0);
  await page.goto(core.url + address("yours:goal.md"));
  await expect(main(page).getByText("Команда в одном файле, её знает только своя программа")).toBeVisible();
  await expect(main(page).getByText("Без описания. Её вызывают косой чертой: /goal")).toBeVisible();
  await button(page, "Править").click();
  await expect(field(page, "Имя")).toHaveCount(0);
  await expect(field(page, "Текст для агента")).toHaveValue(/^Закрой ровно одну/);
});

test("a new skill is given to those who should know it, and opens ready to be written", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/skills`);
  await main(page).getByRole("button", { name: "Новый скилл" }).first().click();
  const form = page.getByRole("dialog", { name: "Новый скилл" });
  // A step back closes the form, and the page under it stays.
  await page.goBack();
  await expect(form).toHaveCount(0);
  await expect(rows(page)).toHaveCount(10);
  await page.goForward();
  await expect(form.getByRole("textbox", { name: "Имя" })).toBeFocused();
  await expect(form.getByRole("button", { name: "Создать" })).toBeDisabled();
  await form.getByRole("textbox", { name: "Имя" }).fill("два слова");
  await form.getByRole("textbox", { name: "Когда его брать" }).fill("Когда просят план");
  await form.getByRole("switch", { name: "Codex" }).click();
  await form.getByRole("button", { name: "Создать" }).click();
  await expect(form.getByRole("alert")).toContainText("без пробелов");
  await form.getByRole("textbox", { name: "Имя" }).fill("plan");
  await page.keyboard.press("Enter");
  await expect(form).toHaveCount(0);
  await expect(page).toHaveURL(core.url + address("yours:plan"));
  expect(core.sent("POST /api/library").at(-1)!.body).toEqual({
    name: "plan",
    description: "Когда просят план",
    programs: ["claude", "antigravity"],
  });
  await expect(field(page, "Текст для агента")).toHaveValue("# plan\n");
  // The form is done, so the way back leads past it.
  if (isMobile) await page.getByRole("link", { name: "Назад" }).click();
  else await page.goBack();
  await expect(page).toHaveURL(`${core.url}/skills`);
  await expect(row(page, "plan")).toBeVisible();
  await expect(form).toHaveCount(0);
});

test("a copy has another name and everything else of the first one", async ({ page, core }) => {
  await page.goto(core.url + address(copy));
  await main(page).getByRole("button", { name: "Действия со скиллом ux-copy" }).click();
  await page.getByRole("menuitem", { name: "Дублировать" }).click();
  const form = page.getByRole("dialog", { name: "Копия ux-copy" });
  await expect(form.getByRole("textbox", { name: "Имя" })).toHaveValue("ux-copy-2");
  await expect(form).toContainText("Другие файлы останутся у первого.");
  await form.getByRole("button", { name: "Создать" }).click();
  await expect(page).toHaveURL(core.url + address("yours:ux-copy-2"));
  expect(core.books.textOf("yours:ux-copy-2")).toBe(core.books.textOf(copy).replace("name: ux-copy", "name: ux-copy-2"));
});

test("a deleted skill goes to the deleted ones, and comes back from there or at once", async ({ page, core }) => {
  await page.goto(core.url + address("yours:tidy"));
  const remove = async () => {
    await main(page).getByRole("button", { name: "Действия со скиллом tidy" }).click();
    await page.getByRole("menuitem", { name: "Удалить" }).click();
  };
  await remove();
  await expect(notice(page, "tidy среди удалённых")).toBeVisible();
  await expect(row(page, "tidy")).toHaveCount(0);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(row(page, "tidy")).toBeVisible();

  await row(page, "tidy").click();
  // Nobody waits until the Mac has gone through its folders again.
  const goOn = core.hold("GET /api/library");
  await remove();
  await expect(row(page, "tidy")).toHaveCount(0);
  await filter(page, "Удалённые");
  await row(page, "tidy").click();
  await expect(main(page).getByRole("heading", { name: "Скилл удалён" })).toBeVisible();
  goOn();
  // It can be read, and nothing else.
  await expect(main(page).getByText("Прибраться в коде рядом").first()).toBeVisible();
  for (const name of ["Править", "Доработать с агентом", "Вызвать в чате"]) await expect(button(page, name)).toHaveCount(0);
  await button(page, "Вернуть").click();
  await expect(main(page).getByRole("heading", { name: "Скилл удалён" })).toHaveCount(0);
  await expect(button(page, "Править")).toBeVisible();

  core.books.books.find(({ id }) => id === "yours:tidy")!.spots[0]!.files["film.mov"] = "x".repeat(2_000_001);
  await remove();
  await expect(notice(page, "В истории нет файла")).toBeVisible();
});

test("one press begins a chat in which an agent improves the skill, with the words not sent yet", async ({ page, core }) => {
  await page.goto(core.url + address("gorynych:walk"));
  await button(page, "Доработать с агентом").click();
  await expect(page).toHaveURL(`${core.url}/new?project=gorynych`);
  const words = page.getByRole("textbox", { name: "С чего начать" });
  await expect(words).toHaveValue("Доработай скилл walk: он лежит в /Users/me/Projects/gorynych/.claude/skills/walk");
  await expect(page.getByRole("combobox", { name: "Проект" })).toHaveText("gorynych");
  expect(core.sent("POST /api/chats")).toEqual([]);

  // For one of the person's own the project is chosen in the form.
  await words.fill("");
  await page.goto(core.url + address("yours:tidy"));
  await button(page, "Доработать с агентом").click();
  await expect(page).toHaveURL(`${core.url}/new`);
  await expect(words).toHaveValue("Доработай скилл tidy: он лежит в /Users/me/.claude/skills/tidy");
});

test("a skill is called in the last chat, before what is written there already", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/order`);
  await messageBox(page).fill("на главной");
  await page.goto(core.url + address(copy));
  await button(page, "Вызвать в чате").click();
  await expect(page).toHaveURL(`${core.url}/chat/order`);
  await expect(messageBox(page)).toHaveValue("/ux-copy на главной");
  await messageBox(page).fill("/tidy здесь");
  await page.goBack();
  await button(page, "Вызвать в чате").click();
  // One call makes way for the other.
  await expect(messageBox(page)).toHaveValue("/ux-copy здесь");
  // One of a project goes to a chat of that project, also when another one is newer.
  core.chat("video").updatedAt = new Date().toISOString();
  await page.goto(core.url + address("gorynych:walk"));
  await button(page, "Вызвать в чате").click();
  await expect(page).toHaveURL(`${core.url}/chat/order`);
  await expect(messageBox(page)).toHaveValue("/walk здесь");

  core.state.chats = [];
  await page.goto(core.url + address(copy));
  await button(page, "Вызвать в чате").click();
  await expect(page.getByRole("textbox", { name: "С чего начать" })).toHaveValue("/ux-copy ");
});

test("everything can be saved as a file, and a refusal leaves the page as it is", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/skills`);
  const fromMenu = async () => {
    await main(page).getByRole("button", { name: "Действия с библиотекой" }).click();
    await page.getByRole("menuitem", { name: "Скачать копию всего" }).click();
  };
  const first = page.waitForEvent("download");
  await fromMenu();
  // WebKit writes a space as an underscore on Linux.
  expect((await first).suggestedFilename().normalize("NFC").replace("_", " ")).toBe("Скиллы 2026-12-24.zip");
  // Without an open skill there is a button for it as well.
  if (!isMobile) {
    const second = page.waitForEvent("download");
    await button(page, "Скачать копию всего").click();
    await second;
  }
  core.failures.push({ request: "GET /api/library/backup", how: "refuse", problem: "Нет места на диске" });
  await fromMenu();
  await expect.poll(() => core.failures.length).toBe(0);
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(`${core.url}/skills`);
  await expect(rows(page).first()).toBeVisible();
});

test("the library is reached from the sidebar, the settings and the search, which knows the skills by name", async ({ page, core, isMobile }) => {
  if (!isMobile) {
    await page.goto(`${core.url}/chats`);
    await page.getByRole("complementary").getByRole("link", { name: "Скиллы" }).click();
    await expect(page).toHaveURL(`${core.url}/skills`);
  }
  await page.goto(`${core.url}/settings`);
  await main(page).getByRole("link", { name: "Скиллы" }).click();
  await main(page).getByRole("link", { name: /^Библиотека скиллов/ }).click();
  await expect(page).toHaveURL(`${core.url}/skills`);

  await page.clock.install();
  await page.goto(`${core.url}/chats`);
  await page.keyboard.press(`${await commandKey(page)}+k`);
  await page.getByRole("combobox").fill("ux");
  // Found among the skills, and chosen with the keys as everything else there.
  const found = page.getByRole("group", { name: "Скиллы" }).getByRole("option", { name: /^ux-copy/ });
  await expect(found).toHaveAttribute("aria-selected", "true");
  // The search asks for them once, however long it is open.
  const asked = core.sent("GET /api/library").length;
  await page.clock.fastForward(60_000);
  await page.waitForTimeout(200);
  expect(core.sent("GET /api/library")).toHaveLength(asked);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "ux-copy" })).toBeVisible();
  await page.keyboard.press(`${await commandKey(page)}+k`);
  await page.getByRole("combobox").fill("новый скилл");
  await page.getByRole("option", { name: "Новый скилл" }).click();
  await expect(page.getByRole("dialog", { name: "Новый скилл" })).toBeVisible();
});

test("the arrows lead through the list and open what they come to, and the open one is always in sight", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "a phone has no arrows");
  manyBooks(core.books, 60);
  await page.goto(`${core.url}/skills`);
  // The field is there before the skills are.
  await expect(rows(page).first()).toBeVisible();
  await main(page).getByRole("searchbox").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("heading", { level: 1, name: "design-critique" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("heading", { level: 1, name: "estimate" })).toBeVisible();
  await expect(row(page, "estimate")).toBeFocused();
  // A choice above the list has arrows of its own.
  await openFilters(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(filterOption(page, "Удалённые")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1, name: "estimate" })).toBeVisible();
  await row(page, "estimate").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("heading", { level: 1, name: "design-critique" })).toBeVisible();

  // The same after a press with the mouse, for which Safari gives the focus to nobody.
  await row(page, "design-critique").click();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("heading", { level: 1, name: "estimate" })).toBeVisible();

  await page.goto(core.url + address(copy));
  await expect(row(page, "ux-copy")).toBeInViewport({ ratio: 1 });
  // Coming from below, a row stops under the search and not behind it.
  await row(page, "ux-copy").focus();
  for (let press = 0; press < 14; press += 1) await page.keyboard.press("ArrowUp");
  const above = await boxOf(main(page).getByRole("search"));
  const open = await boxOf(list(page).locator("[aria-current=page]"));
  expect(open.y).toBeGreaterThanOrEqual(above.y + above.height - 1);

  // Whoever has pressed into a long skill reads that, and the arrows are for it.
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.goto(core.url + address(copy));
  const skill = main(page).locator(".scroller").last();
  await expect.poll(() => skill.evaluate((box) => box.scrollHeight > box.clientHeight + 1)).toBe(true);
  await skill.click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(200);
  await expect(page.getByRole("heading", { level: 1, name: "ux-copy" })).toBeVisible();
});

test("on an iPad held upright the list and the skill are two pages, and an arrow leads back", async ({ page, core }) => {
  await page.setViewportSize({ width: 834, height: 1112 });
  await page.goto(`${core.url}/skills`);
  await row(page, "ux-copy").click();
  await expect(list(page)).toHaveCount(0);
  await expect(versions(page).first()).toBeVisible();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(rows(page)).toHaveCount(10);
  // Turned while the history was open: it stands beside the text now, and the text can be written.
  await page.goto(`${core.url}${address(copy)}/history`);
  await expect(button(page, "Править")).toBeVisible();
  await page.setViewportSize({ width: 1194, height: 834 });
  await expect(page.getByRole("heading", { level: 1, name: "История" })).toBeVisible();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ux-copy" })).toBeVisible();
  await expect(rows(page)).toHaveCount(10);
  // Beside the list there is nothing to go back to.
  await expect(page.getByRole("link", { name: "Назад" })).toHaveCount(0);
});

test("coming back to a long list finds the same row in the same place", async ({ page, core, isMobile }) => {
  // Where the list and the skill are two pages.
  if (!isMobile) await page.setViewportSize({ width: 800, height: 800 });
  manyBooks(core.books, 80);
  await page.goto(`${core.url}/skills`);
  const far = row(page, "kit-50");
  await far.scrollIntoViewIfNeeded();
  const before = (await boxOf(far)).y;
  await far.click();
  await expect(page.getByRole("heading", { level: 1, name: "kit-50" })).toBeVisible();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(far).toBeInViewport();
  expect(Math.abs((await boxOf(far)).y - before)).toBeLessThan(4);
});

test("trouble is told: a list that does not come, a skill that is not there, a version that does not open", async ({ page, core }) => {
  core.failures.push({ request: "GET /api/library", how: "refuse", problem: "Историю скиллов вёл более новый Горыныч" });
  await page.goto(`${core.url}/skills`);
  await expect(main(page).getByRole("alert")).toContainText("Историю скиллов вёл более новый Горыныч");
  await button(page, "Повторить").click();
  await expect(rows(page)).toHaveCount(10);
  await page.goto(core.url + address("yours:nothing"));
  await expect(main(page).getByRole("alert")).toContainText("Такого скилла нет");
  core.failures.push({ request: "/versions/3", how: "refuse", problem: "Такой версии нет" });
  await page.goto(`${core.url}${address(copy)}/history/3`);
  await expect(main(page).getByRole("alert")).toContainText("Такой версии нет");
  await button(page, "Повторить").click();
  await expect(main(page).getByRole("region", { name: "Что изменилось в SKILL.md" })).toBeVisible();
});

test("before there is any skill the page says what one is for", async ({ page, core }) => {
  core.books.books.length = 0;
  await page.goto(`${core.url}/skills`);
  await expect(main(page).getByRole("heading", { name: "Скиллов пока нет" })).toBeVisible();
  await expect(main(page).getByRole("searchbox")).toHaveCount(0);
  // There is nothing to choose from, so the words have the whole page.
  expect((await boxOf(main(page).getByRole("region", { name: "Скиллы" }))).width).toBe((await boxOf(main(page))).width);
  await main(page).getByRole("button", { name: "Новый скилл" }).last().click();
  await expect(page.getByRole("dialog", { name: "Новый скилл" })).toBeVisible();
});
