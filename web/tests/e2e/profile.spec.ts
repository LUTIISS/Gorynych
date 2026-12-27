import type { Page } from "@playwright/test";
import { letIn, test } from "./face-steps.ts";
import { expect, isWide } from "./setup.ts";

const main = (page: Page) => page.getByRole("main");
const section = (page: Page) => main(page).getByRole("region", { name: "Профиль" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Взять профиль" });
const notice = (page: Page) => page.locator("[data-notices]");
const FILE = { name: "Мой Горыныч.gorynych", mimeType: "application/octet-stream", buffer: Buffer.from("PK") };

const chooses = (page: Page) => dialog(page).locator("input[type=file]").setInputFiles(FILE);
const taken = (core: { sent(request: string): { body: any }[] }) => core.sent("POST /api/profile/take").map(({ body }) => body.items);

test("one recognises oneself in the settings, and every line can be thrown out", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/profile`);
  await expect(section(page)).toContainText("Поработай здесь пару дней");
  core.profile.fill();
  await page.reload();
  const own = section(page);
  await expect(own).toContainText("«Запушь»");
  await expect(own).toContainText("34 раза, обычно после правок");
  await expect(own).toContainText("«Проверь на телефоне» чаще слышит Codex 16 из 21");
  await expect(own).toContainText("/code-review");
  await expect(own).toContainText("В профиле: фразы 12, роли 2, скиллы 6, вид, клавиши");
  await expect(own).toContainText("Входов, ключей, чатов, файлов и подключённых устройств в нём не бывает.");

  await own.getByRole("button", { name: "Что сделать: frontend-design" }).click();
  await page.getByRole("menuitem", { name: "Не показывать здесь" }).click();
  await expect(own).not.toContainText("frontend-design");
  expect(core.state.settings.mirrorWithout).toEqual(["skill frontend-design"]);
  await own.getByRole("button", { name: "Что сделать: Запушь" }).click();
  await page.getByRole("menuitem", { name: "Больше не предлагать" }).click();
  await expect.poll(() => core.sent("PATCH /api/replies").map(({ body }) => body)).toEqual([{ do: "never", words: "Запушь" }]);
});

test("the file has what the person leaves in it", async ({ page, core, isMobile }) => {
  core.profile.fill();
  await page.goto(`${core.url}/settings/profile`);
  await section(page).getByRole("button", { name: "Сохранить профиль" }).click();
  const save = page.getByRole("dialog", { name: "Сохранить профиль" });
  await expect(save.getByRole("checkbox")).toHaveCount(11);
  await expect(save).toContainText("Похоже, внутри ключи, поэтому останется здесь: deploy/.env.");
  await save.getByRole("checkbox", { name: "Всегда разрешено" }).uncheck();
  await save.getByRole("checkbox", { name: "Скиллы" }).uncheck();
  test.skip(isMobile, "a phone asks where it should go, and that is a sheet of iOS");
  const saved = page.waitForEvent("download");
  await save.getByRole("button", { name: "Сохранить файл" }).click();
  expect((await saved).suggestedFilename().normalize("NFC").replace("_", " ")).toBe("Мой Горыныч.gorynych");
  expect(core.sent("GET /api/profile/file").map(({ path }) => path)).toEqual(["/api/profile/file?without=allowed,skills"]);
  await expect(save).toHaveCount(0);
});

test("what comes is said before, what opens a door is read first, and one press takes all of it back", async ({ page, core }) => {
  core.state.settings = { text: "small", mode: "auto" };
  await page.goto(`${core.url}/settings/profile`);
  await section(page).getByRole("button", { name: "Взять из файла" }).click();
  await chooses(page);
  await expect(dialog(page)).toContainText("Сделан другим Горынычем: ");
  const comes = dialog(page).getByRole("list", { name: "Что придёт" });
  await expect(comes.getByRole("listitem")).toHaveCount(4);
  await expect(comes.getByRole("checkbox", { name: "Фразы" })).toBeChecked();
  await expect(comes).toContainText("1 новое, 1 отличается");
  await expect(dialog(page)).toContainText("Ещё 1 вещь из файла здесь уже есть.");
  const button = dialog(page).getByRole("button", { name: /^Взять/ });
  await expect(button).toHaveText("Взять 2 фразы, вид, клавиши и расписание");

  // Roles, skills, a wider mode and rules are off, and can be read.
  const careful = dialog(page).getByRole("group", { name: "Сначала прочитай" });
  for (const box of await careful.getByRole("checkbox").all()) await expect(box).not.toBeChecked();
  await expect(careful).toContainText("Здесь «Решает сам», в файле «Без вопросов».");
  await expect(careful.getByRole("listitem").filter({ hasText: "Дизайнер" })).toContainText("Агент прочтёт то, чего здесь не видно.");
  await careful.getByRole("listitem").filter({ hasText: "release-notes" }).getByRole("button", { name: "Прочитать" }).click();
  await expect(careful).toContainText("Read `git log` since the last tag");
  await expect(careful).toContainText("Файлы: SKILL.md, scripts/collect.sh");
  await careful.getByRole("checkbox", { name: "Скилл: release-notes" }).check();

  // What is here in other words stays until the person says otherwise.
  await comes.getByRole("button", { name: /^Вид/ }).click();
  await expect(comes.getByRole("checkbox", { name: "Размер текста" })).not.toBeChecked();
  await expect(comes).toContainText("Здесь «Мельче», в файле «Крупнее».");
  for (const part of ["Фразы", "Клавиши", "Расписание"]) await comes.getByRole("checkbox", { name: part }).uncheck();
  await expect(button).toHaveText("Взять 1 скилл и вид");
  await button.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(notice(page)).toContainText("Взято: 1 скилл и вид.");
  expect(taken(core)).toEqual([[["look", "theme"], ["skills", "release-notes"]]]);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(section(page)).toContainText(/Взято из файла \(сегодня, .+\): 1 скилл и вид\./);

  await notice(page).getByRole("button", { name: "Вернуть как было" }).click();
  await expect(notice(page)).toContainText("Всё как было");
  expect(core.state.settings).toEqual({ text: "small", mode: "auto" });
  await expect(section(page)).not.toContainText("Взято из файла");
});

test("a file dropped anywhere onto the window is taken apart, and beside a message it is no attachment", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "nothing is dropped onto a phone");
  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("textbox", { name: "Сообщение" })).toBeVisible();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(["PK"], "Мой Горыныч.gorynych"));
    for (const kind of ["dragover", "drop"]) document.body.dispatchEvent(new DragEvent(kind, { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  await expect(dialog(page).getByRole("list", { name: "Что придёт" })).toBeVisible();
  expect(core.sent("POST /api/files")).toEqual([]);
  // Behind it the chat is as it was.
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
});

test("another file is refused in words, and the next one can be chosen at once", async ({ page, core }) => {
  core.failures.push({ request: "POST /api/profile/look", how: "refuse", problem: "Это не профиль Горыныча" });
  await page.goto(`${core.url}/settings/profile?open=profile`);
  await chooses(page);
  await expect(dialog(page).getByRole("alert")).toHaveText("Это не профиль Горыныча");
  await chooses(page);
  await expect(dialog(page).getByRole("list", { name: "Что придёт" })).toBeVisible();
});

test("from a phone far away the face is shown once more before anything is taken", async ({ page, core, context, phone }) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings/profile?open=profile`);
  await chooses(page);
  await expect(dialog(page).getByRole("list", { name: "Что придёт" })).toBeVisible();
  core.pass(6);
  await dialog(page).getByRole("button", { name: /^Взять/ }).click();
  await expect(notice(page)).toContainText("Взято: ");
  expect(phone.asked).toHaveLength(1);
});

test("whoever has worked with him before says so at the first meeting", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "on a phone the first page is the list of chats");
  Object.assign(core.state, { projects: [], chats: [], settings: {} });
  core.terminals.talks.splice(0);
  await page.goto(`${core.url}/`);
  await main(page).getByRole("button", { name: "У меня уже есть профиль" }).click();
  await chooses(page);
  await dialog(page).getByRole("button", { name: /^Взять/ }).click();
  await expect(notice(page)).toContainText("Взято: ");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // It goes on where it was.
  await expect(main(page).getByRole("heading", { name: "Горыныч собирает твоих агентов" })).toBeVisible();
});

test("on a new Mac the first chat begins with whom the person usually takes", async ({ page, core }) => {
  core.state.chats = [];
  core.copies.list = [];
  core.state.settings = { usual: [{ provider: "codex", model: "gpt-high" }, { provider: "claude" }] };
  await page.goto(`${core.url}/new?project=gorynych`);
  await expect(main(page).getByRole("checkbox", { name: "Codex Основная" })).toBeChecked();
  await expect(main(page).getByRole("checkbox", { name: "Claude Основная" })).toBeChecked();
  await expect(main(page).getByRole("checkbox", { name: "Antigravity Основная" })).not.toBeChecked();
});

test("what was said by the clock elsewhere fills the form with a press, and folders are only named", async ({ page, core, viewport }) => {
  core.state.settings = { clockIdeas: [{ text: "Что нового за ночь?", rule: { kind: "every", minutes: 30 } }], folderHints: ["Созвоны", "Заметки"] };
  await page.goto(`${core.url}/settings/context`);
  const hint = main(page).getByText("Раньше были подключены: Созвоны, Заметки.");
  await expect(hint).toBeVisible();
  await main(page).getByRole("button", { name: "Понятно" }).click();
  await expect(hint).toHaveCount(0);

  // On a phone the menu of a chat is in the list.
  await page.goto(isWide(viewport?.width) ? `${core.url}/chat/video` : `${core.url}/chats`);
  await page.getByRole("button", { name: /^Действия: Загрузка видео/ }).last().click();
  await page.getByRole("menuitem", { name: "По расписанию" }).click();
  const form = page.getByRole("dialog", { name: "Расписание" });
  await form.getByRole("button", { name: /^Что нового за ночь\?/ }).click();
  await expect(form.getByRole("textbox", { name: "Что говорить" })).toHaveValue("Что нового за ночь?");
  await expect(form.getByRole("radio", { name: "Через промежуток" })).toBeChecked();
});

test("the profile shows what was done on GitHub today and in the year, and a finger reads each day", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/profile`);
  const card = main(page).getByRole("group", { name: "GitHub, you" });
  await expect(card).toContainText("Сегодня45");
  await expect(card).toContainText(/Подряд\d+ д/);
  const squares = card.getByRole("img", { name: new RegExp(`За год на GitHub: ${core.above.days.total}, сегодня: 45`) });
  await expect(squares).toBeVisible();
  const box = (await squares.boundingBox())!;
  const page_ = (await page.viewportSize())!;
  expect(box.x + box.width, "as many weeks as there is room for").toBeLessThanOrEqual(page_.width);
  // The last column ends with today.
  const place = (new Date(`${core.above.days.days.at(-1)!.day}T00:00:00Z`).getUTCDay() + 6) % 7;
  await squares.hover({ position: { x: box.width - 4, y: place * 14 + 5 } });
  await expect(card).toContainText("45 вкладов");
});

test("whoever is not signed in to GitHub reads why there is nothing, and signs in right there", async ({ page, core }) => {
  core.above.days = { days: [], total: 0, at: new Date().toISOString(), problem: "Программа gh не вошла в GitHub", lacks: "login", repair: "gh auth login --scopes read:project" };
  await page.goto(`${core.url}/settings/profile#github`);
  const card = main(page).getByRole("group", { name: "GitHub" });
  await expect(card).toContainText("Программа gh не вошла в GitHub");
  await card.getByRole("button", { name: "Войти в GitHub" }).click();
  await expect(page).toHaveURL(/open=sign-in/);
});
