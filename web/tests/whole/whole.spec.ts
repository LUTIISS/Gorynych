import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { arrived, attach, isDrawn, paper, picture } from "../e2e/file-steps.ts";
import { folderDialog, openFolder } from "../e2e/folder-steps.ts";
import { change, changeField } from "../e2e/message-steps.ts";
import { finishButton, microphone, pretend } from "../e2e/voice-steps.ts";
import { expect, test } from "./desk.ts";
import { begin, connect, lane, say } from "./steps.ts";

test("from a link to two subscriptions that answer at once, and a crash of the Mac loses nothing", async ({
  page,
  desk,
}) => {
  await connect(page, desk);
  // Without them the row would only be poorer, and nobody would hear why. They can be there before the chat is.
  const replies = page.waitForResponse((answer) => /\/api\/chats\/[^/]+\/replies$/.test(answer.url()));
  await begin(page, desk, ["Claude Основная", "Codex Основная"], "который раз");
  await expect(lane(page, "Claude")).toContainText("раз 1");
  await expect(lane(page, "Codex")).toContainText("раз 1");
  expect(await (await replies).json()).toEqual([]);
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

test("what was begun and not sent is there again after the Mac was killed and the page was loaded anew", async ({ page, desk }) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "привет");
  await expect(lane(page, "Claude")).toContainText("Ты сказал: привет");
  const field = page.getByRole("textbox", { name: "Сообщение" });
  const kept = page.waitForResponse((answer) => answer.url().includes("/api/begun/") && answer.ok());
  await field.fill("Полчаса я собирал это задание");
  await kept;
  await desk.stop("SIGKILL");
  await desk.start();
  const address = page.url();
  // Not a word comes from this page any more, only from the Mac.
  await page.close();
  const next = await page.context().newPage();
  await next.goto(address);
  await expect(next.getByRole("textbox", { name: "Сообщение" })).toHaveValue("Полчаса я собирал это задание");
  await next.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(lane(next, "Claude").last()).toContainText("Ты сказал: Полчаса я собирал это задание");
  await next.reload();
  await expect(lane(next, "Claude").last()).toContainText("Ты сказал: Полчаса я собирал это задание");
  await expect(next.getByRole("textbox", { name: "Сообщение" })).toHaveValue("");
});

test("without a line of the usual page a chat is found, read and written on, and somebody who waits gets a yes", async ({ page, desk }) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "который раз");
  await expect(lane(page, "Claude")).toContainText("раз 1");
  // Nothing of ours but the page that the service writes itself.
  await page.route("**/assets/**", (route) => route.abort());
  await page.goto(`${desk.url}/state`);
  await expect(page.getByRole("heading", { name: "Что живо" })).toBeVisible();
  await page.getByRole("link", { name: "который раз" }).click();
  await expect(page.getByText("раз 1", { exact: true })).toBeVisible();
  await page.getByLabel("Сообщение").fill("команда");
  await page.getByRole("button", { name: "Отправить" }).click();
  // The page comes anew by itself while somebody is at work.
  await page.getByRole("button", { name: "Разрешить" }).click({ timeout: 20_000 });
  await expect(page.getByText("Ответ был: да")).toBeVisible({ timeout: 20_000 });
  await page.goto(`${desk.url}/state`);
  await page.getByText("Что в отчёте").click();
  await expect(page.locator("#report")).toContainText("the log, the newest first");
});

test("a crash of the Mac in the middle of an answer: its words stay, and it goes on without a press", async ({ page, desk }) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "медленно 400");
  const answer = lane(page, "Claude");
  await expect(answer).toContainText("кусок60 ");
  await desk.stop("SIGKILL");
  await desk.start();
  await expect(answer).toContainText("Горыныч неожиданно закрылся. Продолжаю с того же места", { timeout: 15_000 });
  await expect(answer).toContainText("Продолжаю.");
  await expect(answer).toContainText("кусок0 кусок1 ");
  await expect(answer).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^(Продолжить|Повторить)/ })).toHaveCount(0);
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

  test(`what is said while ${member} works waits over the field, and said now it is read in the middle`, async ({ page, desk }) => {
    await connect(page, desk);
    await begin(page, desk, [account], "медленно 200");
    await expect(lane(page, member)).toContainText("кусок3");
    await say(page, "потом");
    await say(page, "сразу");
    const line = page.getByRole("region", { name: "Очередь" });
    await line.getByRole("button", { name: "Сейчас: сразу", exact: true }).click();
    await expect(lane(page, member).last()).toContainText("Учёл: сразу");
    await expect(line.getByRole("listitem")).toHaveCount(1);
    // Nobody was stopped, and the other one comes when this answer is over.
    await expect(lane(page, member).last()).toContainText("Ты сказал: потом", { timeout: 30_000 });
    await expect(page.getByText("Остановлено")).toHaveCount(0);
    await expect(line).toHaveCount(0);
  });
}

test("a message is changed, both agents forget the old one, and its version has the agents that remember it", async ({ page, desk }) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная", "Codex Основная"], "который раз");
  await expect(lane(page, "Codex")).toContainText("раз 1");
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 2");
  await expect(lane(page, "Codex").last()).toContainText("раз 2");

  const message = page.getByRole("article", { name: "Твоё сообщение" });
  await change(page);
  await changeField(page).fill("иначе\nкоторый раз");
  // On a phone Enter begins a new line.
  await page.getByRole("form", { name: "Изменение сообщения" }).getByRole("button", { name: "Отправить" }).click();
  await expect(message.last()).toContainText("иначе");
  await expect(message).toHaveCount(2);
  await expect(lane(page, "Claude").last()).toContainText("раз 2");
  await expect(lane(page, "Codex").last()).toContainText("раз 2");

  const versions = page.getByRole("group", { name: "Варианты сообщения" });
  await versions.getByRole("button", { name: "Предыдущий вариант" }).click();
  await expect(message.last()).not.toContainText("иначе");
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 3");
  await expect(lane(page, "Codex").last()).toContainText("раз 3");
  await expect(message).toHaveCount(3);

  // One of them once more, and the page that is loaded anew has the same.
  await lane(page, "Codex").last().getByRole("button", { name: "Ответить заново: Codex" }).click();
  await expect(page.getByRole("group", { name: "Варианты ответа: Codex" })).toContainText("2 из 2");
  await expect(lane(page, "Codex").last()).toContainText("раз 3");
  await page.reload();
  await expect(page.getByRole("group", { name: "Варианты ответа: Codex" })).toContainText("2 из 2");
  await expect(versions).toContainText("1 из 2");
});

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
  await page.goto(`${desk.url}/settings/devices`);
  await page.getByRole("button", { name: /^Отключить/ }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Отключить" }).click();
  await expect(page.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
});

test("a browser that comes by the plain address is told how it gets in, and finds nothing of the page there", async ({ page, desk }) => {
  await connect(page, desk);
  const { port } = new URL(desk.url);
  for (const name of ["localhost", "gorynych.localhost"]) {
    await page.goto(`http://${name}:${port}/accounts`);
    await expect(page.getByRole("heading", { level: 1, name: "Открой Горыныча из его меню" })).toBeVisible();
  }
  await page.goto(`${desk.url}/accounts`);
  await expect(page.getByRole("heading", { level: 1, name: "Подписки" })).toBeVisible();
});

const mode = (page: Page) => page.getByRole("button", { name: /^Режим/ });

for (const [member, account] of [
  ["Claude", "Claude Основная"],
  ["Codex", "Codex Основная"],
  ["Antigravity", "Antigravity Основная"],
] as const) {
  test(`${member} is told to decide by itself, stops waiting at once and asks only about what does harm`, async ({
    page,
    desk,
  }) => {
    await connect(page, desk);
    await begin(page, desk, [account], "команда");
    await expect(page.getByRole("button", { name: "Разрешить" })).toBeVisible();
    // Nobody presses "allow": the mode is changed instead.
    await mode(page).click();
    await page.getByRole("menuitemradio", { name: "Решает сам" }).click();
    await expect(lane(page, member)).toContainText("Ответ был: да");
    await expect(page.getByRole("button", { name: "Разрешить" })).toHaveCount(0);

    await say(page, "команда");
    await expect(lane(page, member).last()).toContainText("Ответ был: да");
    await say(page, "опасная команда");
    await expect(page.getByText("git push").first()).toBeVisible();
    await page.getByRole("button", { name: "Отказать" }).click();
    await expect(page.getByRole("button", { name: "Отказать" })).toHaveCount(0);
  });
}

test("one does the work, the other checks it and sends it back once, and nobody has to say so", async ({ page, desk }) => {
  await connect(page, desk);
  // The stand-in takes its verdicts out of the task.
  const task = "Почини вход, вердикты: Доработать, Принято\nпривет";
  await begin(page, desk, ["Claude Основная", "Codex Основная"], task, "Codex Основная");
  await expect(page.getByRole("button", { name: "Claude закончил, Codex проверяет", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Codex вернул на доработку, круг 2 из 2" })).toBeVisible();
  await expect(lane(page, "Claude").last()).toContainText("Исправил.");
  await expect(page.getByRole("button", { name: "Claude закончил, Codex проверяет, круг 2 из 2" })).toBeVisible();
  await expect(lane(page, "Codex").first()).toContainText("Доработать");
  await expect(lane(page, "Codex").last()).toContainText("Принято");
  // Quiet again: the next word belongs to the person, and goes to the one who works.
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 3");
});

for (const [member, given] of [
  // It knows its skills by their names.
  ["Claude", "/walk все"],
  // It is told where the words of the skill are.
  ["Codex", "skills/walk/SKILL.md"],
] as const) {
  test(`a skill of the project is found after a slash, and ${member} gets it in its own way`, async ({ page, desk }) => {
    await connect(page, desk);
    await begin(page, desk, [`${member} Основная`], "привет");
    await expect(lane(page, member)).toContainText("Ты сказал");
    const field = page.getByRole("textbox", { name: "Сообщение" });
    await field.click();
    await page.keyboard.type("/wa");
    const found = page.getByRole("listbox", { name: "Скиллы и команды" }).getByRole("option", { name: /walk/ });
    await expect(found).toContainText("Пройти по всем экранам");
    await found.click();
    await expect(field).toHaveValue("/walk ");
    // The stand-in repeats what it was given.
    await say(page, "/walk все\nчто слышал");
    await expect(lane(page, member).last()).toContainText(given);
  });
}

test("words are found where they were said, and a chat comes back from the trash with them", async ({ page, desk }) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "Покрась ёлку в синий");
  await expect(lane(page, "Claude")).toContainText("Ты сказал");
  const chat = page.url();
  await begin(page, desk, ["Codex Основная"], "Совсем другое");
  await expect(lane(page, "Codex")).toContainText("Ты сказал");
  const found = async (words: string) => {
    const answer = await page.request.get(`${desk.url}/api/search?q=${encodeURIComponent(words)}`);
    return ((await answer.json()) as { hits: unknown[] }).hits.length;
  };
  // Also by a piece of a word, in other letters.
  expect(await found("ЕЛК син")).toBeGreaterThan(0);

  const id = chat.split("/").at(-1);
  const change = (body: object) =>
    page.request.patch(`${desk.url}/api/chats/${id}`, { data: body, headers: { "x-gorynych": "1" } });
  expect((await change({ deleted: true })).ok()).toBe(true);
  // In the trash as well: whoever looks for it may have thrown it away.
  expect(await found("ёлку")).toBeGreaterThan(0);
  await page.goto(chat);
  await expect(page.getByText("Чат в корзине", { exact: false })).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "Вернуть", exact: true }).click();
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 2");
  expect(await found("ёлку")).toBeGreaterThan(0);
});

test("a picture and a file reach both programs with the words, and are saved again as they were", async ({ page, desk }) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная", "Codex Основная"], "привет");
  await expect(lane(page, "Codex")).toContainText("Ты сказал: привет");
  const [menu, plan] = [picture("меню.png"), paper("план работ.pdf")];
  await attach(page, menu, plan);
  await arrived(page, 2);
  await say(page, "что видишь");
  // The first letters of the picture, and how many bytes have come.
  for (const name of ["Claude", "Codex"]) await expect(lane(page, name).last()).toContainText(`Вижу: PNG ${menu.bytes.length}`);
  await say(page, "что слышал");
  // Said again, it is only told where the file lies.
  await expect(lane(page, "Claude").last()).toContainText("что слышал");

  await page.reload();
  const message = page.getByRole("article", { name: "Твоё сообщение" }).filter({ hasText: "что видишь" });
  // Pictures come when they come into sight.
  await message.scrollIntoViewIfNeeded();
  await expect.poll(() => isDrawn(message.getByRole("img").first())).toBe(true);
  const saved = page.waitForEvent("download");
  await message.getByRole("link", { name: /^Сохранить файл: план работ\.pdf/ }).click();
  const file = await saved;
  // WebKit writes a space as an underscore on Linux.
  expect(file.suggestedFilename().replaceAll("_", " ")).toBe("план работ.pdf");
  expect(readFileSync(await file.path())).toEqual(plan.bytes);
});

test("a tool of a connected service that is allowed for good is not asked about again, until the yes is taken back", async ({
  page,
  desk,
}) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "инструмент");
  await page.getByRole("button", { name: "Разрешать всегда" }).click();
  await expect(lane(page, "Claude")).toContainText("Ответ был: да");
  const allow = page.getByRole("button", { name: "Разрешить" });
  await say(page, "инструмент");
  await expect(lane(page, "Claude")).toHaveCount(2);
  await expect(lane(page, "Claude").last()).toContainText("Ответ был: да");
  await expect(allow).toHaveCount(0);

  await page.goto(`${desk.url}/settings/bounds`);
  await page.getByRole("button", { name: "Убрать figma: use_figma" }).click();
  await expect(page.getByRole("list", { name: "Не спрашивать об этом" })).toHaveCount(0);
  await page.goBack();
  await say(page, "инструмент");
  await expect(allow).toBeVisible();
});

test("a folder with calls is connected, an agent reads there without a word, and asks before it writes", async ({ page, desk }) => {
  const calls = join(dirname(desk.project), "Созвоны");
  mkdirSync(calls);
  writeFileSync(join(calls, "2026-12-24 Команда.md"), "Решили: контакты через QR.");
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "что слышал");
  const chat = page.url();
  await expect(lane(page, "Claude")).not.toContainText("Folders with context");
  await page.goto(`${desk.url}/projects`);
  await page.getByRole("list", { name: "Проекты" }).getByRole("link", { name: "Мой проект", exact: true }).click();
  const context = page.getByRole("region", { name: "Контекст", exact: true });
  await context.getByRole("button", { name: "Подключить папку" }).last().click();
  await openFolder(page, "Созвоны");
  await folderDialog(page).getByRole("button", { name: "Подключить «Созвоны»" }).click();
  const folder = context.getByRole("list", { name: "Папки с контекстом" }).getByRole("listitem");
  await expect(folder).toContainText("1 заметка, последняя только что");
  await expect(context.getByText("контакты через QR")).toBeVisible();

  await page.goto(chat);
  await say(page, "что слышал");
  await expect(lane(page, "Claude").last()).toContainText("2026-12-24 Команда.md");
  await page.getByRole("button", { name: /^Режим/ }).click();
  await page.getByRole("menuitemradio", { name: "Решает сам" }).click();
  await say(page, `выполни: rg -il qr '${calls}'`);
  await expect(lane(page, "Claude").last()).toContainText("Ответ был: да");
  await say(page, `выполни: echo x > '${calls}/new.md'`);
  await page.getByRole("button", { name: "Отказать" }).click();
  await expect(lane(page, "Claude").last()).toContainText("Ответ был: The person said no");
  await page.goBack();
  await expect(folder.getByRole("link", { name: /^Claude читал/ })).toHaveAttribute("href", new URL(chat).pathname);
});

test("a chat alone in a window hears the same answers", async ({ page, desk }) => {
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "привет");
  const own = await page.context().newPage();
  await own.goto(page.url().replace("/chat/", "/w/"));
  await say(own, "который раз");
  await expect(lane(own, "Claude").last()).toContainText("раз 2");
  await expect(lane(page, "Claude").last()).toContainText("раз 2");
});

test("a conversation from a terminal goes on here with its memory, and one that is still open there as a copy", async ({
  page,
  desk,
  isMobile,
}) => {
  const [login, menu] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
  desk.talk(login, "Вход по ссылке", ["Почини вход", "Готово, ссылка живёт пять минут."]);
  desk.talk(menu, "Меню на телефоне", ["Меню уезжает", "Нашёл.", "И что там?", "Готово."]);
  desk.openInTerminal(menu, "busy");
  await connect(page, desk);
  await page.goto(`${desk.url}/sessions`);
  const line = (title: string) => page.getByRole("main").locator("[data-session]").filter({ hasText: title });

  await line("Вход по ссылке").getByRole("button").first().click();
  await expect(lane(page, "Claude")).toContainText("ссылка живёт пять минут");
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 2");

  // It stands among the chats as well, and says what goes on there.
  await page.goto(`${desk.url}/${isMobile ? "chats" : ""}`);
  const open = page.locator("[data-session]").filter({ hasText: "Меню на телефоне" }).first();
  await expect(open.getByRole("button")).toHaveAccessibleName(/В терминале, работает/);
  desk.openInTerminal(menu, "idle");
  await expect(open.getByRole("button")).toHaveAccessibleName(/В терминале, ждёт сообщения/);
  await open.getByRole("button").click();
  await page.getByRole("checkbox", { name: "Codex Основная" }).check();
  await page.getByRole("button", { name: "Продолжить здесь" }).click();
  await expect(page).toHaveURL(/\/chat\//);
  await say(page, "что слышал");
  // One reads what the other remembers.
  await expect(lane(page, "Codex").last()).toContainText("Меню уезжает");
  await expect(lane(page, "Claude").last()).not.toContainText("Меню уезжает");
  await say(page, "который раз");
  await expect(lane(page, "Claude").last()).toContainText("раз 4");
});

test("a skill is corrected in both of its places, and what an agent writes there is a version that can be taken back", async ({
  page,
  desk,
}) => {
  const words = (step: string) => `---\nname: tidy\ndescription: Прибраться\nlicense: MIT\n---\n\n# Порядок\n\n${step}\n`;
  desk.skill("tidy", words("Раз."));
  await connect(page, desk);
  await page.goto(`${desk.url}/skills`);
  const main = page.getByRole("main");
  await main.getByRole("link", { name: /^tidy/ }).click();
  await main.getByRole("button", { name: "Править" }).click();
  await main.getByRole("textbox", { name: "Когда его брать" }).fill('Когда просят: "приберись"');
  await main.getByRole("textbox", { name: "Что поменялось, если хочешь сказать" }).fill("Точнее");
  await main.getByRole("button", { name: /^Сохранить/ }).click();
  const mine = words("Раз.").replace("Прибраться", '"Когда просят: \\"приберись\\""');
  await expect.poll(() => desk.skillTexts("tidy")).toEqual([mine, mine]);

  // An agent goes on from there, and nobody has to ask what it has done.
  await main.getByRole("button", { name: "Читать" }).click();
  desk.skill("tidy", mine.replace("Раз.", "Два."));
  await expect(main.getByText("Два.")).toBeVisible();
  const history = main.getByRole("link", { name: /^История/ });
  if (await history.isVisible()) await history.click();
  const versions = main.locator("ol").getByRole("link");
  await expect(versions).toHaveCount(3);
  await versions.filter({ hasText: "Точнее" }).click();
  await main.getByRole("button", { name: "Вернуть эту версию" }).click();
  await expect(page).not.toHaveURL(/history/);
  await expect(main.getByText("Раз.")).toBeVisible();
  expect(desk.skillTexts("tidy")).toEqual([mine, mine]);
  await page.locator("[data-notices]").getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(main.getByText("Два.")).toBeVisible();
});

test.describe("on a Mac in English", () => {
  test.use({ language: "en" });

  test("everything is said in English from the first page on, and in Russian as soon as that is chosen", async ({ page, desk }) => {
    // The service speaks before anybody is connected.
    await page.goto(desk.url);
    await expect(page.getByRole("heading", { name: "This device is not connected" })).toBeVisible();
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", "en");
    const about = async () => (await page.request.get(`${desk.url}/manifest.webmanifest`)).json();
    expect(await about()).toMatchObject({ name: "Gorynych", lang: "en" });

    await connect(page, desk);
    await begin(page, desk, ["Claude Main"], "команда");
    await expect(page.getByText("Claude asks for permission", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(lane(page, "Claude")).toContainText("Ответ был: да");
    // In the words of the agent, and the command itself lies under them.
    const done = lane(page, "Claude").getByRole("button", { name: "Command Carry out the order" });
    await done.click();
    await expect(lane(page, "Claude").getByRole("region", { name: "Command", exact: true })).toHaveText("rm -rf dist");
    await done.click();
    const chat = page.url();
    // What cannot be done is said by the core.
    const refused = await page.request.get(`${desk.url}/api/projects/nowhere/skills`);
    expect((await refused.json()) as object).toMatchObject({ problem: "There is no such project" });

    const other = await page.context().newPage();
    await other.goto(chat);
    await other.getByRole("textbox", { name: "Message" }).fill("который раз");
    await page.goto(`${desk.url}/settings/look`);
    const languages = page.getByRole("radiogroup", { name: "Language" });
    await expect(languages.getByRole("radio", { name: "Same as the Mac" })).toBeChecked();
    await languages.getByRole("radio", { name: "Русский" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Вид" })).toBeVisible();
    await expect(html).toHaveAttribute("lang", "ru");
    expect(await about()).toMatchObject({ name: "Горыныч", lang: "ru" });
    expect((await (await page.request.get(`${desk.url}/api/projects/nowhere/skills`)).json()) as object).toMatchObject({ problem: "Такого проекта нет" });

    // The other window has come along, with what was begun in it.
    const field = other.getByRole("textbox", { name: "Сообщение" });
    await expect(field).toHaveValue("который раз");
    await field.fill("команда");
    await other.getByRole("button", { name: "Отправить", exact: true }).click();
    await other.getByRole("button", { name: "Разрешить", exact: true }).click();
    const answers = other.getByRole("article", { name: "Ответ: Claude", exact: true });
    await expect(answers.last()).toContainText("Ответ был: да");
    // What was written down keeps the language of its day.
    await expect(answers.first().getByText(/^Command Carry out the order/)).toBeVisible();
    await expect(answers.last().getByText(/^Команда Carry out the order/)).toBeVisible();
  });
});

test("what is said into the page is written down, every word once, also when the app is started anew in the middle", async ({
  page,
  desk,
}) => {
  // Somebody speaks for ten seconds, and on a busy Mac for longer.
  test.setTimeout(120_000);
  await pretend(page, { volume: 0.25, says: Array.from({ length: 24 }, (_, at) => at + 1) });
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "который раз");
  await microphone(page).click();
  // The words are there while one speaks.
  const understood = page.locator("[data-understood]");
  await expect(understood).toContainText("1 2 3 4 5.");
  await desk.stop("SIGKILL");
  await desk.start();
  await expect(understood).toContainText("22 23 24.", { timeout: 60_000 });
  await finishButton(page).click();
  const box = page.getByRole("textbox", { name: "Сообщение" });
  await expect(box).toHaveValue("1 2 3 4 5. 6 7 8 9 10. 11 12 13 14 15. 16 17 18 19 20. 21 22 23 24.");
  await expect(understood).toHaveCount(0);
});
