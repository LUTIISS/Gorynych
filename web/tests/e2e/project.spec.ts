import type { Page } from "@playwright/test";
import { fromAbove, someTasks } from "../mock/from-above.ts";
import { member } from "../mock/world.ts";
import { folderDialog, openFolder } from "./folder-steps.ts";
import { expect, test } from "./setup.ts";
import { messageBox } from "./steps.ts";

const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const copies = (page: Page) => part(page, "Рабочие копии").getByRole("list", { name: "Рабочие копии" });
const words = (page: Page) => page.getByRole("textbox", { name: "С чего начать" });

test("the name of a project leads to its page wherever it stands, and from there one press leads to its chats", async ({ page, core, isMobile }) => {
  fromAbove(core);
  await page.goto(`${core.url}/projects`);
  await page.getByRole("list", { name: "Проекты" }).getByRole("link", { name: "gorynych", exact: true }).click();
  await expect(page).toHaveURL(`${core.url}/project/gorynych`);
  await expect(page.getByRole("heading", { level: 1, name: "gorynych" })).toBeVisible();
  await expect(page.getByText("~/Projects/gorynych", { exact: true })).toBeVisible();

  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("banner").or(page.locator("header")).first().getByRole("link", { name: "gorynych" }).click();
  await expect(page).toHaveURL(`${core.url}/project/gorynych`);

  const list = isMobile ? page.getByRole("main") : page.getByRole("complementary").first();
  await page.goto(isMobile ? `${core.url}/chats` : `${core.url}/chat/safari`);
  await list.getByRole("link", { name: "video-editor", exact: true }).click();
  await expect(page).toHaveURL(`${core.url}/project/video-editor`);
  if (isMobile) {
    await page.getByRole("button", { name: "Действия с проектом video-editor" }).click();
    await page.getByRole("menuitem", { name: "2 чата" }).click();
  } else {
    // One sees at the left where one is.
    await expect(list.locator("[aria-current=page]")).toHaveText("video-editor");
    await page.getByRole("link", { name: "2 чата, проект video-editor" }).click();
  }
  await expect(page).toHaveURL(`${core.url}/chats?project=video-editor`);

  await page.goto(isMobile ? `${core.url}/chats` : `${core.url}/chat/safari`);
  await page.getByRole("button", { name: "Действия с проектом studio-site" }).first().click({ force: true });
  await page.getByRole("menuitem", { name: "Страница проекта" }).click();
  await expect(page).toHaveURL(`${core.url}/project/studio-site`);
});

test("a project from above has the overview and, beside it, tasks, working copies and notes", async ({ page, core }) => {
  fromAbove(core);
  // Hidden beside the chats, and here all the same.
  core.state.settings = { overview: { hidden: ["plan"] } };
  await page.goto(`${core.url}/project/gorynych`);
  await expect(page.getByRole("heading", { level: 2 }).filter({ visible: true })).toContainText([
    "Сводка",
    "Задачи",
    "Рабочие копии",
    "Контекст",
  ]);
  await expect(part(page, "План")).toContainText("62%");
  await expect(part(page, "Что дальше").getByRole("listitem")).toHaveCount(4);

  // With no chat at hand a line begins a new one.
  await part(page, "Что дальше").getByRole("listitem").nth(2).click({ button: "right" });
  await page.getByRole("menuitem", { name: "В новый чат" }).click();
  await expect(page).toHaveURL(`${core.url}/new?project=gorynych`);
  await expect(words(page)).toHaveValue("Сверить палитры с новым значком");
});

test("a task shows its labels, review, checks, branch, and what lies on the Mac about it", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych`);
  const pulls = part(page, "Задачи").getByRole("list", { name: "Пул-реквесты" }).locator("> li");
  // What is broken comes first, then what can be merged.
  await expect(pulls).toHaveCount(3);
  await expect(pulls.nth(0)).toContainText("Проверки не прошли");
  await expect(pulls.nth(1)).toContainText("#31");
  await expect(pulls.nth(1)).toContainText("Можно вливать");
  await expect(pulls.nth(1)).toContainText("limits-tabs");
  await expect(pulls.nth(1)).toContainText("закрывает #18");
  await expect(pulls.nth(1).getByRole("link", { name: "Подложку держит сама вкладка" })).toHaveAttribute(
    "href",
    "https://github.com/example/gorynych/pull/31",
  );
  const issues = part(page, "Задачи").getByRole("list", { name: "Открытые задачи" }).locator("> li");
  await expect(issues.nth(0)).toContainText("ошибка");
  await expect(issues.nth(0)).toContainText("в работе: #31");
  await expect(issues.filter({ hasText: "Собрать тексты" })).toContainText("Созвон со студией");
  await pulls.nth(1).getByRole("link", { name: "Подложка вкладки растягивается в Safari" }).click();
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
});

test("a task begins a chat with its words, its address and its working copy", async ({ page, core, isMobile }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych`);
  const issue = part(page, "Задачи").getByRole("listitem").filter({ hasText: "Страница дёргается при повороте iPad" }).first();
  if (isMobile) {
    await issue.getByRole("button", { name: "Действия с задачей 24" }).click();
    await page.getByRole("menuitem", { name: "Начать чат" }).click();
  } else await issue.getByRole("button", { name: /^Начать чат/ }).click();
  await expect(words(page)).toHaveValue(
    "Возьми задачу #24: Страница дёргается при повороте iPad\nhttps://github.com/example/gorynych/issues/24",
  );
  await expect(page.getByRole("combobox", { name: "Рабочая копия" })).toContainText("ipad-turn");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(page).toHaveURL(/\/chat\//);
  expect(core.sent("POST /api/chats")[0]!.body).toMatchObject({
    projectId: "gorynych",
    folder: "/Users/me/Projects/gorynych-trees/ipad-turn",
  });
  // The chat says where it works.
  await expect(page.getByText("копия ipad-turn")).toBeVisible();
});

test("trouble with GitHub is told in its own words, and it can be asked again", async ({ page, core }) => {
  fromAbove(core);
  core.above.tasks.gorynych = {
    at: new Date().toISOString(),
    problem: "На этом Mac нет программы gh, а задачи приходят через неё",
    lacks: "program",
    repair: "brew install gh",
    boards: [],
    tasks: [],
  };
  await page.goto(`${core.url}/project/gorynych`);
  await expect(part(page, "Задачи")).toContainText("На этом Mac нет программы gh");
  await expect(part(page, "Задачи").getByRole("button", { name: "Скопировать команду" })).toBeVisible();
  core.above.tasks.gorynych = { at: new Date().toISOString(), boards: [], tasks: someTasks() };
  await part(page, "Задачи").getByRole("button", { name: "Спросить GitHub ещё раз" }).click();
  await expect(part(page, "Задачи").getByRole("list", { name: "Пул-реквесты" })).toBeVisible();
  expect(core.sent("GET /api/projects/gorynych/tasks?anew=true")).toHaveLength(1);
});

test("a working copy says how far it is and who works there", async ({ page, core }) => {
  fromAbove(core);
  const chat = core.chat("safari");
  chat.folder = "/Users/me/Projects/gorynych-trees/limits-tabs";
  await page.goto(`${core.url}/project/gorynych`);
  const list = copies(page).locator("> li");
  await expect(list).toHaveCount(4);
  await expect(list.nth(0)).toContainText("основная");
  await expect(list.nth(0)).toContainText("3 файла изменено, впереди на 2");
  await expect(list.nth(1)).toContainText("всё в коммитах, впереди на 4, позади на 1");
  await expect(list.nth(1)).toContainText("Подложку держит сама вкладка");
  await expect(list.nth(1).getByRole("link", { name: "Подложка вкладки растягивается в Safari" })).toBeVisible();
  await expect(list.nth(3)).toContainText("папки больше нет");

  // When somebody ends, files may have changed, and the copies are looked at again at once.
  core.setMember(core.actor("safari").id, { state: "working" });
  await expect(list.nth(1).getByRole("link")).toContainText("Claude работает");
  core.above.trees.gorynych![1]!.changed = 5;
  core.actor("safari").finish();
  await expect(list.nth(1)).toContainText("5 файлов изменено");
});

test("a new copy is made on a branch, and a chat can begin there", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych`);
  await part(page, "Рабочие копии").getByRole("button", { name: "Новая копия" }).click();
  const field = page.getByRole("textbox", { name: "Название ветки" });
  await expect(field).toBeFocused();
  await expect(part(page, "Рабочие копии")).toContainText("Ляжет рядом с проектом, в ~/Projects/gorynych-trees.");
  await field.fill("две ветки");
  await field.press("Enter");
  await expect(part(page, "Рабочие копии")).toContainText("Так ветку назвать нельзя");
  await field.fill("feature/board");
  await part(page, "Рабочие копии").getByRole("button", { name: "Создать" }).click();
  await expect(copies(page).locator("> li").last()).toContainText("feature/board");
  await expect(field).toHaveCount(0);
  const notice = page.getByRole("status").filter({ hasText: "Копия feature/board готова" });
  await notice.getByRole("button", { name: "Новый чат здесь" }).click();
  await expect(page.getByRole("combobox", { name: "Рабочая копия" })).toContainText("feature/board");
});

test("a copy with unsaved work is not thrown away, and a clean one asks first", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych`);
  const list = copies(page).locator("> li");
  const remove = async (name: string) => {
    await list.filter({ hasText: name }).first().getByRole("button", { name: `Действия с копией ${name}` }).click();
    await page.getByRole("menuitem", { name: "Убрать" }).click();
    return page.getByRole("alertdialog", { name: `Убрать копию ${name}?` });
  };
  await remove("ipad-turn");
  const kept = page.getByRole("alertdialog", { name: "Копию ipad-turn убирать рано" });
  await expect(kept).toContainText("Не в коммитах: src/part-1.ts, src/part-2.ts, src/part-3.ts и ещё 9.");
  await expect(kept.getByRole("button", { name: "Попросить сохранить" })).toBeVisible();
  await kept.getByRole("button", { name: "Отмена" }).click();
  const gone = await remove("limits-tabs");
  await expect(gone).toContainText("Ветка limits-tabs и её коммиты останутся в проекте.");
  await gone.getByRole("button", { name: "Убрать" }).click();
  await expect(gone).toHaveCount(0);
  await expect(list).toHaveCount(3);
  // The folder of the project itself is no copy that could go.
  await list.first().getByRole("button", { name: "Действия с копией main" }).click();
  await expect(page.getByRole("menuitem", { name: "Новый чат здесь" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Убрать" })).toHaveCount(0);
});

test("a new chat chooses among the copies of its project, and only when there are several", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/new?project=gorynych`);
  const choice = page.getByRole("combobox", { name: "Рабочая копия" });
  await expect(choice).toHaveText("main");
  await choice.click();
  // The one whose folder is gone is no place to work in, and the last one is not there yet.
  await expect(page.getByRole("option")).toHaveText([/^main/, /^limits-tabs/, /^ipad-turn/, /^Новая копия/]);
  await page.getByRole("option", { name: /^limits-tabs/ }).click();
  await words(page).fill("Посмотри, что осталось");

  // Another project has no such copy. Whoever only wanted to have a look finds it chosen when they come back.
  await page.getByRole("combobox", { name: "Проект" }).click();
  await page.getByRole("option", { name: /^studio-site/ }).click();
  await expect(choice).toHaveCount(0);
  await page.getByRole("combobox", { name: "Проект" }).click();
  await page.getByRole("option", { name: /^gorynych/ }).click();
  await expect(choice).toHaveText(/^limits-tabs/);

  // A clone and one of its copies may both be projects. They have the same copies, so the choice stays.
  core.above.trees["studio-site"] = core.above.trees.gorynych!;
  await page.reload();
  await page.getByRole("combobox", { name: "Проект" }).click();
  await page.getByRole("option", { name: /^studio-site/ }).click();
  await expect(choice).toHaveText(/^limits-tabs/);
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(page).toHaveURL(/\/chat\//);
  expect(core.sent("POST /api/chats")[0]!.body).toMatchObject({ projectId: "studio-site", folder: "/Users/me/Projects/gorynych-trees/limits-tabs" });
});

test("a chat that begins in another project than the copy was chosen in works in the folder of that project", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/new?project=gorynych`);
  await page.getByRole("combobox", { name: "Рабочая копия" }).click();
  await page.getByRole("option", { name: /^limits-tabs/ }).click();
  await page.getByRole("combobox", { name: "Проект" }).click();
  await page.getByRole("option", { name: /^studio-site/ }).click();
  await expect(page.getByRole("combobox", { name: "Рабочая копия" })).toHaveCount(0);
  await words(page).fill("Посмотри, что осталось");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(page).toHaveURL(/\/chat\//);
  expect(core.sent("POST /api/chats")[0]!.body.folder).toBeUndefined();
});

test("notes are searched, with the found words marked", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych`);
  const notes = part(page, "Контекст");
  const list = notes.getByRole("list", { name: "Созвоны и заметки" }).getByRole("listitem");
  await expect(list).toHaveCount(4);
  await notes.getByRole("searchbox", { name: "Найти в заметках" }).fill("агентов вопрос");
  await expect(list).toHaveCount(1);
  await expect(list.locator("mark")).toHaveText(["агентов", "вопрос"]);
  await notes.getByRole("searchbox").fill("ракета");
  await expect(notes).toContainText("Ничего с такими словами.");
  await notes.getByRole("button", { name: "Очистить" }).click();
  await expect(list).toHaveCount(4);

  // In a browser nothing on the Mac can be opened, but the way to the file goes into a chat.
  await expect(list.first().getByRole("button", { name: "2026-12-22 Созвон со студией", exact: true })).toHaveCount(0);
  await list.first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Открыть заметку" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "В новый чат" }).click();
  await expect(words(page)).toHaveValue("/Users/me/Notes/Созвоны/2026-12-22 Созвон со студией.md");
});

test("in the app a note opens in its program, and the folder of the project in the Finder", async ({ page, core }) => {
  fromAbove(core);
  core.app = { atLogin: false };
  await page.goto(`${core.url}/project/gorynych`);
  await part(page, "Контекст").getByRole("button", { name: "Доска", exact: true }).click();
  await expect.poll(() => core.sent("POST /api/projects/gorynych/notes/open").map(({ body }) => body)).toEqual([
    { path: "/Users/me/Notes/Идеи/Доска.md" },
  ]);
  await copies(page).locator("> li").nth(1).getByRole("button", { name: "Действия с копией limits-tabs" }).click();
  await page.getByRole("menuitem", { name: "Показать в Finder" }).click();
  const copy = encodeURIComponent("/Users/me/Projects/gorynych-trees/limits-tabs");
  await expect.poll(() => core.sent(`POST /api/projects/gorynych/reveal?path=${copy}`).length).toBe(1);
});

test("folders with context are connected and disconnected on the page of the project", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/project/gorynych`);
  const folders = part(page, "Контекст").getByRole("list", { name: "Папки с контекстом" }).getByRole("listitem");
  await expect(folders).toHaveCount(1);
  await expect(folders.first()).toContainText("~/Notes");
  await part(page, "Контекст").getByRole("button", { name: "Подключить папку" }).click();
  await openFolder(page, "Projects");
  await openFolder(page, "archive");
  await folderDialog(page).getByRole("button", { name: "Подключить «archive»" }).click();
  await expect(folderDialog(page)).toHaveCount(0);
  await expect(folders).toHaveCount(2);
  await expect(folders.nth(1)).toContainText("~/Projects/archive");
  await folders.first().getByRole("button", { name: "Отключить Notes" }).click();
  await expect(folders).toHaveCount(1);
  expect(core.sent("PUT /api/projects/gorynych/sources").map(({ body }) => body.paths)).toEqual([
    ["/Users/me/Notes", "/Users/me/Projects/archive"],
    ["/Users/me/Projects/archive"],
  ]);
});

test("a project that is not in the list says so and leads back", async ({ page, core }) => {
  await page.goto(`${core.url}/project/nowhere`);
  await expect(page.getByRole("heading", { level: 1, name: "Такого проекта нет" })).toBeVisible();
  await page.getByRole("link", { name: "К проектам" }).click();
  await expect(page).toHaveURL(`${core.url}/projects`);
});

test("beside a chat a task goes into the message, and its other chats are one press away", async ({ page, core, isMobile }) => {
  test.skip(isMobile, "the same menu, reached with a longer way");
  fromAbove(core);
  core.state.settings = { overview: { shown: true, face: "project" } };
  core.chat("order").members.push(member("order", core.state.accounts[4]!));
  await page.goto(`${core.url}/chat/order`);
  const tasks = page.getByRole("region", { name: "Задачи" }).getByRole("listitem");
  await expect(tasks).toHaveCount(5);
  await tasks.nth(2).hover();
  await tasks.nth(2).getByRole("button", { name: "В чат: Страница дёргается при повороте iPad" }).click();
  await expect(messageBox(page)).toHaveValue(/^Возьми задачу #24: .*\nhttps:\/\/github\.com\/example\/gorynych\/issues\/24$/);
  await tasks.nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Открыть чат «Подложка вкладки растягивается в Safari»" }).click();
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
});
