import { fromAbove, someDigest, someNotes } from "../mock/from-above.ts";
import { earlier } from "../mock/world.ts";
import { folderDialog, openFolder } from "./folder-steps.ts";
import { addLine, block, face, linesOf, openOverview, overview, overviewButton, wordsOf } from "./overview-steps.ts";
import { expect, test } from "./setup.ts";
import { boxOf, commandKey, messageBox } from "./steps.ts";

const digestOf = "/api/projects/gorynych/digest";

test("the overview says at the first look what was done, how far the plan is, what is next and what not to forget", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await expect(overview(page).getByRole("heading", { level: 3 })).toHaveText([
    "За последнее время",
    /^План/,
    "Что дальше",
    "Не забыть",
    "Задачи",
    "Рабочие копии",
    "Созвоны и заметки",
  ]);
  await expect(overview(page).getByText("12 мин назад")).toBeVisible();
  await expect(linesOf(page, "За последнее время")).toHaveCount(4);
  const plan = block(page, "План");
  await expect(plan).toContainText("62%");
  await expect(plan.getByRole("img", { name: "Сделано 62%" })).toBeVisible();
  // The steps ahead are read at once, those behind on a press.
  await expect(plan.getByRole("list", { name: "Осталось" }).getByRole("listitem")).toHaveCount(3);
  await expect(plan.getByText("Вход по лицу")).toHaveCount(0);
  await plan.getByRole("button", { name: "Сделано 5 шагов" }).click();
  await expect(plan.getByText("Вход по лицу")).toBeVisible();
  await expect(linesOf(page, "Что дальше").nth(3)).toContainText("Позвать двух дизайнеров на пробу");
  await expect(linesOf(page, "Не забыть")).toHaveCount(3);
});

test("the first overview tells who writes it and from what, and begins only with a press", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await expect(overview(page).getByText("Соберёт Claude Haiku 5 из чатов, git и заметок, секунд десять.")).toBeVisible();
  // Asked "if old", the core would begin at once.
  expect(core.sent(`POST ${digestOf}`)).toHaveLength(0);
  // What the person has to say does not wait for it.
  await addLine(page, "Не забыть", "Спросить про домен");
  await expect(linesOf(page, "Не забыть")).toHaveText([/^Спросить про домен/]);

  await overview(page).getByRole("button", { name: "Собрать", exact: true }).click();
  await expect(overview(page).getByRole("status").filter({ hasText: "Собираю сводку, это секунд десять" })).toBeVisible();
  expect(core.sent(`POST ${digestOf}`)[0]!.body).toEqual({ ifOld: false });
  core.above.written("gorynych", someDigest({ at: new Date().toISOString() }));
  await expect(linesOf(page, "За последнее время")).toHaveCount(4);
  await expect(overview(page).getByText("только что")).toBeVisible();
  await expect(linesOf(page, "Не забыть").first()).toContainText("Спросить про домен");
});

test("with nobody signed in the overview says so and leads to a sign-in", async ({ page, core }) => {
  for (const account of core.state.accounts) account.status = "signed_out";
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await expect(overview(page)).toContainText("Собрать её пока некому: войди хотя бы в одну подписку.");
  await overview(page).getByRole("button", { name: "Добавить подписку" }).click();
  await expect(page.getByRole("dialog").filter({ hasText: "Какую программу подключаем?" })).toBeVisible();
});

test("while a new overview is written the old one stays, and a failure is told in words", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await overview(page).getByRole("button", { name: "Обновить" }).click();
  await expect(overview(page).getByRole("status").filter({ hasText: "Собираю новую" })).toBeVisible();
  await expect(linesOf(page, "За последнее время")).toHaveCount(4);
  // A tick does not make the sign go away, although the answer to it says nothing about the new one.
  await linesOf(page, "Не забыть").first().getByRole("checkbox").check();
  await expect.poll(() => core.sent(`PATCH ${digestOf}`).length).toBe(1);
  await expect(overview(page).getByText("Собираю новую")).toBeVisible();

  core.above.notWritten("gorynych", "Модель думала слишком долго");
  await expect(overview(page).getByRole("alert")).toHaveText("Новая сводка не собралась. Модель думала слишком долго");
  await expect(linesOf(page, "За последнее время")).toHaveCount(4);
  await expect(overview(page).getByText("12 мин назад")).toBeVisible();
  await overview(page).getByRole("button", { name: "Повторить" }).click();
  await expect(overview(page).getByRole("alert")).toHaveCount(0);
  await expect(overview(page).getByText("Собираю новую")).toBeVisible();
});

test("the overview keeps itself fresh while it is seen", async ({ page, core, isMobile }) => {
  fromAbove(core);
  await page.clock.install();
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  const asked = () => core.sent(`POST ${digestOf}`).map(({ body }) => body.ifOld);
  await expect.poll(asked).toEqual([true]);
  // Nothing has happened since the last one, so the Mac writes nothing.
  await expect(overview(page).getByText("Собираю новую")).toHaveCount(0);
  core.actor("safari").say("Ещё одна правка.");
  await page.clock.fastForward("05:00");
  await expect.poll(asked).toEqual([true, true]);
  await expect(overview(page).getByText("Собираю новую")).toBeVisible();
  core.above.written("gorynych", { lately: [{ text: "Сделана ещё одна правка" }] });
  await expect(linesOf(page, "За последнее время")).toHaveText(["Сделана ещё одна правка"]);

  if (isMobile) await overview(page).getByRole("button", { name: "Назад" }).click();
  else await overviewButton(page).click();
  await expect(overview(page)).toHaveCount(0);
  await page.clock.fastForward("30:00");
  expect(asked()).toHaveLength(2);
});

test("after a break of the connection the overview is asked for again", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await expect(linesOf(page, "Не забыть")).toHaveCount(3);
  await core.stop();
  core.above.put("gorynych", { remember: [] });
  await core.wakeUp();
  await expect(linesOf(page, "Не забыть")).toHaveCount(0, { timeout: 15_000 });
});

test("a line is ticked, corrected, added and thrown away, at once and on the Mac", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  const next = linesOf(page, "Что дальше");
  const release = core.hold(`PATCH ${digestOf}`);
  await next.nth(2).getByRole("checkbox", { name: "Сверить палитры с новым значком" }).check();
  await expect(next.nth(2).locator("[data-words]")).toHaveCSS("text-decoration-line", "line-through");

  await wordsOf(next.nth(3)).click();
  const field = next.nth(3).getByRole("textbox", { name: "Изменить" });
  await expect(field).toBeFocused();
  await field.fill("Позвать трёх дизайнеров");
  await field.press("Enter");
  await expect(next.nth(3)).toContainText("Позвать трёх дизайнеров");

  await addLine(page, "Что дальше", "Показать доску студии");
  await addLine(page, "Что дальше", "Поднять версию");
  await expect(next).toHaveCount(6);
  // Ticked before the Mac has given it a name.
  await next.nth(4).getByRole("checkbox").check();
  release();
  await expect.poll(() => core.above.digest("gorynych").next.map(({ text, done }) => [text, done])).toEqual([
    ["Разрешить Codex запустить сервер, без этого порядок не проверить", false],
    ["Решить, оставляем ли анимацию вкладок: вариант Codex лежит рядом", false],
    ["Сверить палитры с новым значком", true],
    ["Позвать трёх дизайнеров", false],
    ["Показать доску студии", true],
    ["Поднять версию", false],
  ]);
  await expect(next).toHaveCount(6);

  // A line without words is no line.
  await wordsOf(next.nth(5)).click();
  await next.nth(5).getByRole("textbox").fill("");
  await next.nth(5).getByRole("textbox").press("Enter");
  await expect(next).toHaveCount(5);
  await expect.poll(() => core.above.digest("gorynych").next.length).toBe(5);
});

test("Escape leaves a line as it was, and the overview stays open", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  const line = linesOf(page, "Не забыть").first();
  await wordsOf(line).click();
  await line.getByRole("textbox").fill("Что-то другое");
  await line.getByRole("textbox").press("Escape");
  await expect(line).toContainText("Номер версии меняется в двух местах");
  await expect(overview(page)).toBeVisible();
  expect(core.sent(`PATCH ${digestOf}`)).toHaveLength(0);
});

test("a line can also be corrected and taken into the chat from its menu", async ({ page, core, isMobile }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  const line = linesOf(page, "Не забыть").first();
  const choose = async (name: string) => {
    if (isMobile) await line.getByRole("button", { name: /^Действия:/ }).click();
    else await line.click({ button: "right" });
    await page.getByRole("menuitem", { name }).click();
  };
  await choose("Изменить");
  const field = line.getByRole("textbox", { name: "Изменить" });
  await expect(field).toBeFocused();
  // The menu has given the focus back to nobody.
  await page.waitForTimeout(150);
  await expect(field).toBeFocused();
  await field.fill("Номер версии стоит в двух местах");
  await field.press("Enter");
  await expect.poll(() => core.above.digest("gorynych").remember[0]?.text).toBe("Номер версии стоит в двух местах");
  await choose("В чат");
  await expect(messageBox(page)).toHaveValue("Номер версии стоит в двух местах");
  await page.waitForTimeout(150);
  await expect(messageBox(page)).toBeFocused();
});

test("a pasted list becomes lines", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await addLine(page, "Не забыть", "- Поднять версию\n- Собрать\n- Выложить");
  await expect(linesOf(page, "Не забыть")).toHaveCount(6);
  await expect.poll(() => core.above.digest("gorynych").remember.slice(3).map(({ text }) => text)).toEqual([
    "Поднять версию",
    "Собрать",
    "Выложить",
  ]);
});

test("words the Mac has not taken stay in their place and can be sent again", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  core.failures.push({ request: `PATCH ${digestOf}`, how: "drop", times: 2 });
  await addLine(page, "Не забыть", "Продлить домен");
  const line = linesOf(page, "Не забыть").last();
  await expect(line.getByRole("alert")).toHaveText("Не сохранилось. Нет связи с Mac.");
  await expect(line).toContainText("Продлить домен");
  await line.getByRole("button", { name: "Повторить: Продлить домен" }).click();
  await expect(line.getByRole("alert")).toBeVisible();
  await expect.poll(() => core.sent(`PATCH ${digestOf}`).length).toBe(2);
  await line.getByRole("button", { name: "Повторить: Продлить домен" }).click();
  await expect(line.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => core.above.digest("gorynych").remember.at(-1)?.text).toBe("Продлить домен");

  // A tick has no words to lose. It is taken back with a notice.
  core.failures.push({ request: `PATCH ${digestOf}`, how: "refuse", problem: "Этой строки больше нет" });
  await line.getByRole("checkbox").click();
  await expect(page.getByRole("status").filter({ hasText: "Не сохранилось. Этой строки больше нет" })).toBeVisible();
  await expect(line.getByRole("checkbox")).not.toBeChecked();
});

test("a new overview does not take a line from under the hands", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await wordsOf(linesOf(page, "Что дальше").nth(2)).click();
  const field = block(page, "Что дальше").getByRole("textbox", { name: "Изменить" });
  await field.fill("Сверить все четыре палитры");
  core.above.written("gorynych", { lately: [{ text: "Всё новое" }], next: [], remember: [] });
  await expect(linesOf(page, "За последнее время")).toHaveText(["Всё новое"]);
  await expect(field).toHaveValue("Сверить все четыре палитры");
  await field.press("Enter");
  await expect.poll(() => core.above.digest("gorynych").next.map(({ text }) => text)).toEqual([
    "Позвать двух дизайнеров на пробу",
    "Сверить все четыре палитры",
  ]);
});

test("a line goes into the field for the message, under the words that are there", async ({ page, core, isMobile }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Посмотри, пожалуйста:");
  await openOverview(page);
  const line = linesOf(page, "Что дальше").nth(2);
  if (isMobile) {
    await line.getByRole("button", { name: "Действия: Сверить палитры с новым значком" }).click();
    await page.getByRole("menuitem", { name: "В чат" }).click();
    // The overview makes way: the words are seen where they have gone.
    await expect(overview(page)).toHaveCount(0);
  } else {
    await line.hover();
    await line.getByRole("button", { name: "В чат: Сверить палитры с новым значком" }).click();
  }
  await expect(messageBox(page)).toHaveValue("Посмотри, пожалуйста:\nСверить палитры с новым значком");
  await expect(messageBox(page)).toBeFocused();
});

test("a line leads to the chat it has come from, and the overview goes along", async ({ page, core, isMobile }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  // One that has come from this very chat has nowhere to lead.
  await expect(linesOf(page, "За последнее время").nth(0).getByRole("link")).toHaveCount(0);
  await expect(linesOf(page, "Что дальше").nth(1).getByRole("link")).toHaveCount(0);
  if (!isMobile) await block(page, "Не забыть").getByRole("textbox").fill("Не дописано");
  const [line, there] = [linesOf(page, "Что дальше").nth(0), "Открыть чат «Порядок лимитов в боковой панели»"];
  if (isMobile) {
    // The sign is too small for a finger, so the way is in the menu.
    await line.getByRole("button", { name: /^Действия:/ }).click();
    await page.getByRole("menuitem", { name: there }).click();
  } else await line.getByRole("link", { name: there }).click();
  await expect(page).toHaveURL(`${core.url}/chat/order`);
  if (isMobile) return void (await expect(overview(page)).toHaveCount(0));
  await expect(linesOf(page, "Что дальше").nth(1).getByRole("link")).toBeVisible();
  await linesOf(page, "За последнее время").nth(0).getByRole("link").click();
  await expect(page).toHaveURL(`${core.url}/chat/safari`);
});

test("behind the overview of a phone nothing counts as read", async ({ page, core, isMobile }) => {
  test.skip(!isMobile, "beside the chat it covers nothing");
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  core.sayTo("safari", "Ещё раз", [core.actor("safari").id]);
  await expect.poll(() => core.member(core.actor("safari").id).state).toBe("working");
  core.actor("safari").say("Готово.");
  core.actor("safari").finish();
  await page.waitForTimeout(400);
  expect(core.chat("safari").unread).toBe(true);
  await overview(page).getByRole("button", { name: "Назад" }).click();
  await expect.poll(() => core.chat("safari").unread).toBe(false);
});

test("beside a chat in the trash nothing is said to anybody", async ({ page, core }) => {
  fromAbove(core);
  core.chat("safari").deletedAt = earlier(3_600_000);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await linesOf(page, "Что дальше").first().getByRole("button", { name: /^Действия:/ }).filter({ visible: true }).or(linesOf(page, "Что дальше").first()).first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Изменить" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "В чат" })).toHaveCount(0);
});

test("what cannot be reached is said in words, with a way to try again", async ({ page, core }) => {
  fromAbove(core);
  core.failures.push({ request: "GET /api/projects/gorynych/tasks", how: "refuse", problem: "GitHub не ответил: 502" });
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  const tasks = block(page, "Задачи");
  await expect(tasks.getByRole("alert")).toHaveText("Задачи не пришли. GitHub не ответил: 502");
  await expect(linesOf(page, "За последнее время")).toHaveCount(4);
  await tasks.getByRole("button", { name: "Повторить" }).click();
  await expect(tasks.getByRole("listitem")).toHaveCount(5);

  core.failures.push({ request: `GET ${digestOf}`, how: "refuse", problem: "Такого проекта нет" });
  await page.reload();
  await expect(overview(page)).toBeVisible();
  await expect(overview(page).getByRole("alert")).toContainText("Сводка не загрузилась");
  await expect(overview(page).getByRole("alert")).toContainText("Такого проекта нет");
  await overview(page).getByRole("button", { name: "Повторить" }).click();
  await expect(linesOf(page, "За последнее время")).toHaveCount(4);
});

test("what lies at hand says why there is nothing", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await expect(block(page, "Задачи")).toContainText("У этого проекта нет репозитория на GitHub");
  await expect(block(page, "Рабочие копии")).toContainText("В этой папке нет git, поэтому и копий нет.");
  await expect(block(page, "Созвоны и заметки")).toContainText("Подключи папку с созвонами, планами или заметками");
  // Not a word is lost of what `gh` needs.
  core.above.tasks.gorynych = {
    at: new Date().toISOString(),
    problem: "Программа gh не вошла в GitHub",
    lacks: "login",
    repair: "gh auth login",
    boards: [],
    tasks: [],
  };
  core.above.put("gorynych", { at: earlier(60_000) });
  await page.reload();
  await expect(overview(page)).toBeVisible();
  await expect(block(page, "Задачи")).toContainText("Программа gh не вошла в GitHub");
  await expect(block(page, "Задачи")).toContainText("gh auth login");
  await expect(block(page, "За последнее время")).toContainText("За последние сутки здесь было тихо.");
  await expect(block(page, "План")).toContainText("Плана не нашлось.");
});

test("a folder with notes is connected right from the overview, and the notes are there", async ({ page, core }) => {
  const home = core.folders.home!;
  const notes = { name: "Notes", path: "/Users/me/Notes", git: false };
  const withNotes = { ...home, folders: [...home.folders, notes] };
  const inside = { path: notes.path, home: home.home, parent: home.home, folders: [] };
  core.folders = { ...core.folders, home: withNotes, [home.home]: withNotes, [notes.path]: inside };
  core.above.notes.gorynych = someNotes();
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await block(page, "Созвоны и заметки").getByRole("button", { name: "Подключить папку" }).click();
  await openFolder(page, "Notes");
  await folderDialog(page).getByRole("button", { name: "Подключить «Notes»" }).click();
  await expect(folderDialog(page)).toHaveCount(0);
  expect(core.sent("PUT /api/projects/gorynych/sources")[0]!.body).toEqual({ paths: ["/Users/me/Notes"] });
  expect(core.sent("POST /api/projects")).toHaveLength(0);
  await expect(overview(page)).toBeVisible();
  await expect(block(page, "Созвоны и заметки").getByRole("listitem")).toHaveCount(4);
});

test("blocks fold, change places and go away, and stay like that", async ({ page, core }) => {
  fromAbove(core);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await block(page, "План").getByRole("button", { name: /^План/ }).click();
  await expect(block(page, "План").getByText("Подпись и упаковка приложения")).toHaveCount(0);
  // The one thing worth knowing is still there.
  await expect(block(page, "План")).toContainText("62%");

  await overview(page).getByRole("button", { name: "Настроить сводку" }).click();
  const menu = page.getByRole("dialog", { name: "Настроить сводку" });
  await menu.getByRole("button", { name: "Выше: Что дальше" }).click();
  await menu.getByRole("button", { name: "Выше: Что дальше" }).click();
  await expect(menu.getByRole("button", { name: "Выше: Что дальше" })).toBeDisabled();
  await menu.getByRole("checkbox", { name: "Рабочие копии" }).uncheck();
  await page.keyboard.press("Escape");
  const names = overview(page).getByRole("heading", { level: 3 });
  const arranged = ["Что дальше", "За последнее время", /^План/, "Не забыть", "Задачи", "Созвоны и заметки"];
  await expect(names).toHaveText(arranged);
  await expect.poll(() => core.state.settings.overview).toMatchObject({ folded: ["plan"], hidden: ["trees"] });

  await page.reload();
  await expect(overview(page)).toBeVisible();
  await expect(names).toHaveText(arranged);
  await overview(page).getByRole("button", { name: "Настроить сводку" }).click();
  await menu.getByRole("button", { name: "Вернуть как было" }).click();
  await expect(names).toHaveCount(7);
  await expect(names.first()).toHaveText("За последнее время");
});

test("the person chooses who writes the overview", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page);
  await overview(page).getByRole("button", { name: "Настроить сводку" }).click();
  await page.getByRole("combobox", { name: "Кто собирает" }).click();
  await page.getByRole("option", { name: /^Claude Sonnet 5/ }).click();
  await expect.poll(() => core.state.settings.digest).toEqual({ account: "claude/own", model: "sonnet" });
  await page.keyboard.press("Escape");
  await expect(overview(page)).toContainText("Соберёт Claude Sonnet 5 из чатов");
  await overview(page).getByRole("button", { name: "Настроить сводку" }).click();
  await page.getByRole("combobox", { name: "Кто собирает" }).click();
  await page.getByRole("option", { name: /^Самая лёгкая модель/ }).click();
  await expect.poll(() => core.state.settings.digest).toBeUndefined();
});

test.describe("on a wide screen", () => {
  test.skip(({ isMobile }) => isMobile, "a phone has a screen for it");

  test("the overview opens and closes with its button and its keys, and stays as it was left", async ({ page, core }) => {
    fromAbove(core);
    await page.goto(`${core.url}/chat/safari`);
    await expect(messageBox(page)).toBeVisible();
    await expect(overview(page)).toHaveCount(0);
    const keys = `${await commandKey(page)}+Alt+b`;
    await page.keyboard.press(keys);
    await expect(overview(page)).toBeVisible();
    await expect(messageBox(page)).toBeFocused();
    await page.reload();
    await expect(overview(page)).toBeVisible();
    // Beside the chat and not over it.
    const [chat, panel] = [await boxOf(messageBox(page)), await boxOf(overview(page))];
    expect(chat.x + chat.width).toBeLessThanOrEqual(panel.x);
    await page.keyboard.press(keys);
    await expect(overview(page)).toHaveCount(0);
    await overviewButton(page).click();
    await overview(page).getByRole("button", { name: "Скрыть сводку" }).click();
    await expect(overview(page)).toHaveCount(0);
    await expect.poll(() => core.state.settings.overview).toMatchObject({ shown: false });
  });

  test("its edge is pulled with the mouse or moved with the arrows, and the width is kept", async ({ page, core }) => {
    fromAbove(core);
    core.state.settings = { overview: { shown: true, face: "project" } };
    await page.goto(`${core.url}/chat/safari`);
    const edge = page.getByRole("separator", { name: "Ширина сводки" });
    const before = await boxOf(overview(page));
    expect(before.width).toBe(360);
    await page.mouse.move(before.x, 400);
    await page.mouse.down();
    await page.mouse.move(before.x - 40, 400, { steps: 4 });
    expect((await boxOf(overview(page))).width).toBe(400);
    // The Mac hears of it only when the hand lets go.
    expect(core.sent("PATCH /api/settings")).toHaveLength(0);
    await page.mouse.move(before.x - 300, 400, { steps: 4 });
    await page.mouse.up();
    expect((await boxOf(overview(page))).width).toBe(440);
    await expect.poll(() => core.state.settings.overview).toMatchObject({ width: 440 });
    await edge.press("ArrowRight");
    await expect.poll(() => core.state.settings.overview).toMatchObject({ width: 424 });
    await page.reload();
    await expect.poll(async () => (await boxOf(overview(page))).width).toBe(424);
  });

  test("where there is no room beside the chat it lies over it, and goes with Escape or a line taken from it", async ({ page, core }) => {
    fromAbove(core);
    core.state.settings = { overview: { shown: true, face: "project" } };
    await page.setViewportSize({ width: 1120, height: 800 });
    await page.goto(`${core.url}/chat/safari`);
    await expect(messageBox(page)).toBeVisible();
    await expect(overview(page)).toHaveCount(0);
    await openOverview(page);
    await expect(page).toHaveURL(/open=overview/);
    await page.keyboard.press("Escape");
    await expect(overview(page)).toHaveCount(0);
    await page.keyboard.press(`${await commandKey(page)}+Alt+b`);
    const line = linesOf(page, "Не забыть").first();
    await line.hover();
    await line.getByRole("button", { name: /^В чат/ }).click();
    await expect(overview(page)).toHaveCount(0);
    await expect(messageBox(page)).toHaveValue("Номер версии меняется в двух местах");
  });

  test("a line is taken away with the keyboard, and the hand goes on from the next one", async ({ page, core }) => {
    fromAbove(core);
    core.state.settings = { overview: { shown: true, face: "project" } };
    await page.goto(`${core.url}/chat/safari`);
    const lines = linesOf(page, "Не забыть");
    await wordsOf(lines.first()).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("End");
    await page.keyboard.type("!");
    await page.keyboard.press("Enter");
    await expect(wordsOf(lines.first())).toHaveText("Номер версии меняется в двух местах!");
    await expect(wordsOf(lines.first())).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Enter");
    await expect(lines).toHaveCount(2);
    await expect(wordsOf(lines.first())).toBeFocused();
  });
});

test.describe("a window of its own", () => {
  test.skip(({ isMobile }) => isMobile, "a phone has no windows");

  test.beforeEach(({ core }) => {
    fromAbove(core);
    core.state.settings = { overview: { shown: true, face: "project" } };
  });

  test("the overview is taken out into a window and called back from it", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    const opening = page.waitForEvent("popup");
    await overview(page).getByRole("button", { name: "В отдельном окне" }).click();
    const own = await opening;
    await expect(own).toHaveURL(`${core.url}/o/gorynych`);
    await expect(own).toHaveTitle("Сводка: gorynych");
    await expect(own.getByRole("heading", { level: 1, name: "gorynych" })).toBeVisible();
    await expect(own.getByRole("list", { name: "Не забыть" }).getByRole("listitem")).toHaveCount(3);
    // Nothing leads from there to other places.
    await expect(own.getByRole("navigation")).toHaveCount(0);

    // Here there is room for the one of the chat now, and in its old place a line says where it is.
    await expect(face(page, "Чат")).toBeChecked();
    await face(page, "Проект").check();
    await expect(overview(page).getByText("Сводка проекта в своём окне")).toBeVisible();
    const closing = own.waitForEvent("close");
    await own.getByRole("button", { name: "Вернуть в окно чата" }).click();
    await closing;
    await expect(linesOf(page, "Не забыть")).toHaveCount(3);
    await expect(overview(page).getByText("Сводка проекта в своём окне")).toHaveCount(0);
  });

  test("the window can also be called back from the chat, and closing it is enough", async ({ page, core }) => {
    await page.goto(`${core.url}/chat/safari`);
    const open = async () => {
      const opening = page.waitForEvent("popup");
      await overview(page).getByRole("button", { name: "В отдельном окне" }).click();
      const own = await opening;
      await face(page, "Проект").check();
      await expect(overview(page).getByText("Сводка проекта в своём окне")).toBeVisible();
      return own;
    };
    const own = await open();
    // Brought forward and not opened a second time.
    await overview(page).getByRole("button", { name: "Показать окно" }).click();
    expect(page.context().pages()).toHaveLength(2);
    const closing = own.waitForEvent("close");
    await page.getByRole("button", { name: "Вернуть сюда" }).click();
    await closing;
    await expect(linesOf(page, "Не забыть")).toHaveCount(3);

    const again = await open();
    await again.evaluate(() => window.close());
    await expect(linesOf(page, "Не забыть")).toHaveCount(3);
    expect(core.state.settings["overviewOut:gorynych"]).toBeUndefined();
  });

  test("a line that has come from a chat opens the window of that chat, and words are taken by the clipboard", async ({ page, core, context, browserName }) => {
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(`${core.url}/o/gorynych`);
    const lines = page.getByRole("list", { name: "Что дальше" }).getByRole("listitem");
    const opening = page.waitForEvent("popup");
    await lines.first().getByRole("link").click();
    await expect(await opening).toHaveURL(`${core.url}/w/order`);
    await lines.nth(2).hover();
    await lines.nth(2).getByRole("button", { name: /^Скопировать/ }).click();
    await expect(page.getByText("Скопировано")).toBeVisible();
    if (browserName === "chromium") {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Сверить палитры с новым значком");
    }
  });

  test("the window of a chat has the overview too, and everything in it opens windows", async ({ page, core }) => {
    await page.setViewportSize({ width: 560, height: 780 });
    await page.goto(`${core.url}/w/safari`);
    await openOverview(page);
    const opening = page.waitForEvent("popup");
    await linesOf(page, "За последнее время").nth(1).getByRole("link").click();
    await expect(await opening).toHaveURL(`${core.url}/w/order`);
    await expect(page).toHaveURL(/\/w\/safari/);
    await linesOf(page, "Не забыть").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "В чат" }).click();
    await expect(messageBox(page)).toHaveValue("Номер версии меняется в двух местах");
  });

  test("in the app the windows hear of each other through the Mac, and one that cannot close itself says so", async ({ page, core, context }) => {
    core.app = { atLogin: false };
    await page.goto(`${core.url}/chat/safari`);
    await expect(overview(page)).toBeVisible();
    // The app makes the window by itself, and the page that has asked for it gets nothing back.
    const own = await context.newPage();
    await own.goto(`${core.url}/o/gorynych`);
    await expect(overview(page).getByText("Сводка проекта в своём окне")).toBeVisible();
    await own.keyboard.press(`${await commandKey(own)}+Alt+b`);
    await expect(own.getByText("Сводка снова в окне чата")).toBeVisible();
    await expect(own.getByText("Это окно можно закрыть.")).toBeVisible();
    await expect(linesOf(page, "Не забыть")).toHaveCount(3);
    await own.getByRole("button", { name: "Оставить здесь" }).click();
    await expect(own.getByRole("list", { name: "Не забыть" })).toBeVisible();
    await expect(overview(page).getByText("Сводка проекта в своём окне")).toBeVisible();
  });

  test("a window whose word did not get through stays open", async ({ page, core }) => {
    core.failures.push({ request: "PATCH /api/settings", how: "drop" });
    await page.goto(`${core.url}/o/gorynych`);
    await expect(page.getByRole("list", { name: "Не забыть" })).toBeVisible();
    await expect.poll(() => core.sent("PATCH /api/settings").length).toBe(1);
    await page.waitForTimeout(300);
    await expect(page.getByRole("list", { name: "Не забыть" })).toBeVisible();
  });
});
