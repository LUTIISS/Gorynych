import type { Page } from "@playwright/test";
import { fromTerminal } from "../mock/from-terminal.ts";
import { account, earlier } from "../mock/world.ts";
import { expect, isWide, test } from "./setup.ts";
import { chip, commandKey, filter, lanes, messageBox, messages } from "./steps.ts";

const DAY = 24 * 3_600_000;

const main = (page: Page) => page.getByRole("main");
/** Among the chats: in the sidebar, or on the page of chats of a phone. */
const list = (page: Page) => page.getByRole("navigation", { name: "Чаты", exact: true });
const open = (page: Page, title: string | RegExp) => list(page).locator("[data-session]").filter({ hasText: title });
const lines = (page: Page) => main(page).locator("[data-session]");
const line = (page: Page, title: string | RegExp) => lines(page).filter({ hasText: title });
const question = (page: Page, title: string) => page.getByRole("dialog", { name: title });
const goOn = (page: Page) => page.getByRole("button", { name: "Продолжить здесь" });
const notice = (page: Page, words: string) => page.locator("[data-notices]").filter({ hasText: words });
const who = (page: Page, name: string) => page.getByRole("checkbox", { name, exact: true });

/** What the page has asked to be opened. */
const opened = (core: { sent(request: string): { body: any }[] }) => core.sent("POST /api/sessions/open").map(({ body }) => body);

test.beforeEach(({ core }) => fromTerminal(core));

test("what is open in a terminal stands among the chats of its project and says what goes on there", async ({ page, core }) => {
  await page.goto(core.url);
  const reviews = open(page, "Разобрать отзывы").getByRole("button");
  await expect(reviews).toHaveAccessibleName(/^Разобрать отзывы за неделю В терминале, работает/);
  await expect(open(page, "Почему сборка").getByRole("button")).toHaveAccessibleName(/В терминале, ждёт сообщения/);
  const own = list(page).locator("section").filter({ has: page.getByRole("link", { name: /^gorynych/ }) });
  await expect(own.locator("[data-session]")).toHaveCount(2);
  // Its folder is no project, so it says where it is.
  const others = list(page).locator("section").filter({ has: page.getByRole("heading", { name: "В других папках" }) });
  await expect(others.locator("[data-session]")).toHaveText(/Посмотреть логи сервера за ночь.*~\/logs/);
  // What lies in the programs and is not open is on a page of its own.
  await expect(open(page, "Собрать меню")).toHaveCount(0);

  core.terminals.set("reviews", { live: "idle" });
  await expect(reviews).toHaveAccessibleName(/В терминале, ждёт сообщения/);
  core.terminals.set("reviews", { live: undefined });
  await expect(open(page, "Разобрать отзывы")).toHaveCount(0);

  await own.getByRole("button", { name: "Чаты: gorynych" }).click();
  await expect(own.getByRole("link", { name: /^gorynych/ })).toHaveAccessibleName("gorynych 1 в терминале 1 чат");
  await expect(own.locator("[data-session]")).toHaveCount(0);
});

test("one press and one button, and it goes on here with everything that was said, as every new chat does", async ({ page, core }) => {
  await page.goto(core.url);
  await open(page, "Разобрать отзывы").getByRole("button").click();
  const ask = question(page, "Разобрать отзывы за неделю");
  await expect(ask).toContainText("В терминале всё останется как есть, здесь пойдёт копия.");
  await expect(ask).toContainText("До твоего первого сообщения чат показывает, что происходит в терминале.");
  await expect(ask.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(who(page, "Claude Основная")).toBeChecked();
  await goOn(page).click();
  await expect(page).toHaveURL(/\/chat\//);
  await expect(ask).toHaveCount(0);
  await expect(messages(page)).toHaveText([/Разобрать отзывы за неделю/, /Сгруппируй по темам/]);
  await expect(lanes(page, "Claude").first()).toContainText("Прочитал 214 отзывов");
  await expect(lanes(page, "Claude").last()).toContainText("самая большая про поиск");
  // Nobody is named, so the Mac would not open it twice, and the mode is the one of every new chat.
  const wish = { key: expect.any(String), provider: "claude", accountId: "claude/own", id: "reviews", mode: "auto" };
  expect(opened(core)).toEqual([wish]);
  await expect(page.getByRole("button", { name: "Режим: Решает сам" })).toBeVisible();

  await page.goto(core.url);
  // It has a row of its own now, and the terminal needs none beside it.
  await expect(list(page).getByRole("link", { name: /Разобрать отзывы/ })).toBeVisible();
  await expect(open(page, "Разобрать отзывы")).toHaveCount(0);
});

test("any subscription goes on with it: by its memory or by reading what was said", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await line(page, "Разобрать отзывы").getByRole("button").first().click();
  const ask = question(page, "Разобрать отзывы за неделю");
  await who(page, "Claude Основная").uncheck();
  await expect(ask).toContainText("Отметь, кто продолжит.");
  await expect(goOn(page)).toBeDisabled();
  await who(page, "Claude Работа").check();
  await who(page, "Codex Основная").check();
  await expect(ask).toContainText("Claude помнит весь разговор. Codex прочтёт, что было сказано.");
  // The one that has to sign in first is not offered.
  await expect(ask.getByRole("checkbox")).toHaveCount(4);
  await goOn(page).click();
  await expect(page).toHaveURL(/\/chat\//);
  expect(opened(core)[0].members).toEqual([
    { accountId: "codex/own", mode: "auto" },
    { accountId: "claude/Работа", mode: "auto" },
  ]);
  await expect(page.getByRole("button", { name: "Режим: Решает сам" })).toBeVisible();
});

test("another subscription of Codex does not remember it either, and whoever has said it keeps the name", async ({ page, core }) => {
  core.setAccount("codex/Вторая", { status: "ready" });
  await page.goto(`${core.url}/sessions`);
  await line(page, "Собрать меню").hover();
  await line(page, "Собрать меню").getByRole("button", { name: /^Действия/ }).click();
  await page.getByRole("menuitem", { name: "Выбрать, кто продолжит" }).click();
  const ask = question(page, "Собрать меню для кофейни");
  await expect(ask).toContainText("Это тот же разговор, с ним можно вернуться и в терминал. Codex помнит весь разговор.");
  await who(page, "Codex Вторая").check();
  await expect(ask).toContainText("Codex Основная помнит весь разговор. Codex Вторая прочтёт, что было сказано.");
  await who(page, "Codex Основная").uncheck();
  await expect(ask).toContainText("В терминале всё останется как есть, здесь пойдёт копия. Codex прочтёт, что было сказано.");
  await goOn(page).click();
  await expect(page).toHaveURL(/\/chat\//);
  await expect(lanes(page, "Codex Основная")).toContainText("Готово, проверил запуском.");
});

test("a subscription that has signed out is asked about before a chat is opened that nobody could answer in", async ({ page, core }) => {
  core.setAccount("claude/own", { status: "signed_out" });
  await page.goto(`${core.url}/sessions`);
  // It is not open in a terminal, and still there is something to ask.
  await line(page, "Переименовать токены").getByRole("button").first().click();
  await expect(who(page, "Claude Основная")).toBeDisabled();
  await expect(question(page, "Переименовать токены темы")).toContainText("Нужно войти");
  await expect(who(page, "Claude Работа")).toBeChecked();
  expect(opened(core)).toEqual([]);
});

test("the page has what is open first, then everything by day, and narrows it by program, project and words", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await expect(lines(page)).toHaveCount(10);
  const parts = main(page).locator("section");
  await expect(parts.nth(0)).toContainText("Открыты сейчас");
  // Those at work first.
  await expect(parts.nth(0).locator("[data-session]")).toHaveText([/Разобрать/, /Субтитры/, /Почему сборка/, /Посмотреть логи/]);
  await expect(parts.nth(1)).toContainText("Вчера");
  await expect(line(page, "Субтитры")).toContainText("video-editor, копия captions");
  await expect(line(page, "Переименовать")).toContainText("gorynych/web");
  await expect(line(page, "Письмо о переносе")).toContainText("Домашняя папка");
  await expect(line(page, "Посмотреть логи")).toContainText("Работа");

  await filter(page, "Codex");
  await expect(lines(page)).toHaveText([/Собрать меню/, /Письмо/]);
  await expect(chip(page, "Codex")).toBeVisible();
  await main(page).getByRole("searchbox").fill("recipes");
  await expect(lines(page)).toHaveText([/Собрать меню/]);
  await expect(page).toHaveURL(/q=recipes/);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ program: "codex", q: "recipes" });
  await page.reload();
  await expect(lines(page)).toHaveText([/Собрать меню/]);
  await main(page).getByRole("searchbox").fill("ракета");
  await expect(main(page).getByRole("heading", { name: "Ничего не подошло" })).toBeVisible();
  await main(page).getByRole("button", { name: "Сбросить" }).last().click();
  await expect(lines(page)).toHaveCount(10);

  // A project is asked for by itself: from everywhere only the newest hundred come.
  await filter(page, "gorynych");
  await expect(lines(page)).toHaveText([/Разобрать/, /Почему сборка/, /Переименовать/]);
  expect(core.sent("GET /api/sessions?project=gorynych")).toHaveLength(1);
});

test("what is open is there at once, while the programs are still asked", async ({ page, core }) => {
  const release = core.hold("GET /api/sessions");
  await page.goto(`${core.url}/sessions`);
  await expect(lines(page)).toHaveCount(4);
  await expect(main(page).getByText("Спрашиваю программы")).toBeVisible();
  release();
  await expect(lines(page)).toHaveCount(10);
  await expect(main(page).getByText("Спрашиваю программы")).toHaveCount(0);
});

test("one that is not open in a terminal needs no question, and a long one shows that it is being opened", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  const release = core.hold("POST /api/sessions/open");
  await line(page, "Собрать меню").getByRole("button").first().click();
  await expect(line(page, "Собрать меню")).toContainText("Открываю");
  // Impatience opens nothing else.
  await line(page, "Цвет ссылок").getByRole("button").first().click();
  release();
  await expect(page.getByRole("heading", { level: 1, name: "Собрать меню для кофейни" })).toBeVisible();
  await expect(messageBox(page)).toBeVisible();
  expect(opened(core)).toHaveLength(1);
  // Its folder has become a project.
  await expect(main(page).getByRole("link", { name: "recipes" })).toBeVisible();

  await page.goBack();
  const here = line(page, "Собрать меню");
  await expect(here).toContainText("Уже здесь");
  await here.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Собрать меню для кофейни" })).toBeVisible();
  expect(opened(core)).toHaveLength(1);
});

test("a chat that was thrown away does not keep its conversation", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await line(page, "Собрать меню").getByRole("button").first().click();
  await expect(page).toHaveURL(/\/chat\//);
  const chat = core.state.chats.at(-1)!;
  chat.deletedAt = new Date().toISOString();
  core.pushChat(chat.id);
  await page.goBack();
  await expect(line(page, "Собрать меню")).not.toContainText("Уже здесь");
  await line(page, "Собрать меню").getByRole("button").first().click();
  await expect.poll(() => core.state.chats.filter(({ title }) => title === "Собрать меню для кофейни").length).toBe(2);
});

test("a conversation that is here already can be given to somebody else, as a chat of its own", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await line(page, "Собрать меню").getByRole("button").first().click();
  await expect(page).toHaveURL(/\/chat\//);
  await page.goBack();
  await line(page, "Собрать меню").hover();
  await line(page, "Собрать меню").getByRole("button", { name: /^Действия/ }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Перейти в чат", "Выбрать, кто продолжит"]);
  await page.getByRole("menuitem", { name: "Выбрать, кто продолжит" }).click();
  // Even the same one gets a copy: the first chat goes on with the conversation itself.
  await expect(question(page, "Собрать меню для кофейни")).toContainText("здесь пойдёт копия");
  await goOn(page).click();
  await expect.poll(() => opened(core).length).toBe(2);
  expect(opened(core)[1].members).toEqual([{ accountId: "codex/own", mode: "auto" }]);
});

test("what does not open says why at its line, and a lost answer makes no second chat", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await line(page, "Разложить старые").getByRole("button").first().click();
  const item = main(page).getByRole("listitem").filter({ hasText: "Разложить старые" });
  await expect(item.getByRole("alert")).toHaveText("Папки /Volumes/HDD/archive больше нет, а разговор живёт в ней");

  core.failures.push({ request: "POST /api/sessions/open", how: "lose" });
  await line(page, "Собрать меню").getByRole("button").first().click();
  await expect(main(page).getByRole("alert")).toHaveText("Нет связи с Mac.");
  await line(page, "Собрать меню").locator("a, button").first().click();
  await expect(page).toHaveURL(/\/chat\//);
  expect(core.state.chats.filter(({ title }) => title === "Собрать меню для кофейни")).toHaveLength(1);
});

test("whoever has gone elsewhere meanwhile is not taken away, and hears that it is ready", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  const release = core.hold("POST /api/sessions/open");
  await line(page, "Собрать меню").getByRole("button").first().click();
  await expect(line(page, "Собрать меню")).toContainText("Открываю");
  await page.evaluate(() => {
    history.pushState(null, "", "/accounts");
  });
  await expect(page.getByRole("heading", { level: 1, name: "Подписки" })).toBeVisible();
  release();
  await expect(notice(page, "«Собрать меню для кофейни» теперь среди чатов")).toBeVisible();
  await expect(page).toHaveURL(`${core.url}/accounts`);
  await page.getByRole("button", { name: "Перейти в чат" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Собрать меню для кофейни" })).toBeVisible();
});

test("a program that cannot be asked is named, and the others have told theirs", async ({ page, core }) => {
  core.terminals.problems = [
    { provider: "codex", accountId: "codex/Вторая", problem: "Программа не отвечает" },
    { provider: "antigravity", accountId: "antigravity/own", problem: "Нет сети" },
  ];
  await page.goto(`${core.url}/sessions`);
  await expect(main(page).getByText("Разговоры Codex Вторая не пришли. Программа не отвечает")).toBeVisible();
  // There is only one of these.
  await expect(main(page).getByText("Разговоры Antigravity не пришли. Нет сети")).toBeVisible();
  await expect(line(page, "Цвет ссылок")).toBeVisible();
  core.terminals.problems = [];
  await main(page).getByRole("button", { name: "Повторить" }).click();
  await expect(main(page).getByText(/^Разговоры .* не пришли/)).toHaveCount(0);

  core.failures.push({ request: "GET /api/sessions", how: "refuse", problem: "Диск не читается" });
  await page.reload();
  await expect(main(page).getByRole("alert")).toContainText("Разговоры не пришли. Диск не читается");
  // What is open is known from elsewhere.
  await expect(lines(page)).toHaveCount(4);
  await main(page).getByRole("button", { name: "Повторить" }).click();
  await expect(lines(page)).toHaveCount(10);
});

test("the question stays when the terminal is closed meanwhile, after a reload, and goes with a step back", async ({ page, core }) => {
  await page.goto(`${core.url}/sessions`);
  await line(page, "Разобрать отзывы").getByRole("button").first().click();
  const ask = question(page, "Разобрать отзывы за неделю");
  await expect(ask).toContainText("В терминале, работает");
  core.terminals.set("reviews", { live: undefined });
  await expect(ask).toContainText("Это тот же разговор, с ним можно вернуться и в терминал.");
  await expect(ask).not.toContainText("В терминале, работает");
  await page.reload();
  await expect(ask).toContainText("Это тот же разговор");
  await page.goBack();
  await expect(ask).toHaveCount(0);
  await expect(page).toHaveURL(`${core.url}/sessions`);

  await page.goto(`${core.url}/sessions?open=session&for=nobody`);
  await expect(page.getByRole("dialog")).toContainText("Этого разговора больше нет");
});

test("a terminal that is closed under the question is not told to be open, though its list is not here yet", async ({ page, core }) => {
  core.hold("GET /api/sessions");
  await page.goto(core.url);
  await open(page, "Разобрать отзывы").getByRole("button").click();
  const ask = question(page, "Разобрать отзывы за неделю");
  await expect(ask).toContainText("В терминале всё останется как есть");
  core.terminals.set("reviews", { live: undefined });
  await expect(ask).toContainText("Это тот же разговор, с ним можно вернуться и в терминал.");
  await expect(goOn(page)).toBeEnabled();
});

test("the page is reached from a new chat, the search, a project and from below the chats", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/new`);
  await main(page).getByRole("link", { name: "Из терминала" }).click();
  await expect(page).toHaveURL(`${core.url}/sessions`);

  await page.goto(`${core.url}/chats`);
  await page.keyboard.press(`${await commandKey(page)}+k`);
  await page.getByRole("combobox").fill("терминал");
  await page.getByRole("option", { name: "Из терминала", exact: true }).click();
  await expect(page).toHaveURL(`${core.url}/sessions`);

  // Nothing of it is a chat yet, so the search leads on to where it is.
  await page.goto(`${core.url}/chats`);
  await page.keyboard.press(`${await commandKey(page)}+k`);
  await page.getByRole("combobox").fill("субтитры");
  await page.getByRole("button", { name: "Искать в разговорах из терминала" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(lines(page)).toHaveText([/Субтитры/]);

  await page.goto(`${core.url}/project/gorynych`);
  await main(page).getByRole("button", { name: "Действия с проектом gorynych" }).click();
  await page.getByRole("menuitem", { name: "Из терминала" }).click();
  await expect(page).toHaveURL(`${core.url}/sessions?project=gorynych`);
  await expect(lines(page)).toHaveCount(3);

  await page.goto(isMobile ? `${core.url}/chats` : `${core.url}/projects`);
  await list(page).getByRole("link", { name: /^Из терминала/ }).click();
  await expect(page).toHaveURL(`${core.url}/sessions`);
});

test("before there is anything the page says what it is for", async ({ page, core }) => {
  core.terminals.talks.length = 0;
  core.terminals.tell();
  await page.goto(`${core.url}/sessions`);
  await expect(main(page).getByRole("heading", { name: "Здесь будут разговоры из терминала" })).toBeVisible();
  await expect(main(page).getByRole("searchbox")).toHaveCount(0);
  await page.goto(`${core.url}/sessions?project=studio-site`);
  await expect(main(page).getByRole("heading", { name: "В проекте studio-site таких разговоров пока нет" })).toBeVisible();
});

test("somebody without any chat finds what is open in a terminal instead of an empty page", async ({ page, core }) => {
  core.state.chats = [];
  await page.goto(`${core.url}/chats`);
  await expect(main(page).locator("[data-session]")).toHaveCount(4);
});

test.describe("back into the terminal", () => {
  test.beforeEach(async ({ context, browserName }) => {
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  });

  /** From the menu of a chat, wherever it stands. */
  async function act(page: Page, title: string, action: string) {
    const row = page.locator("[data-chat]").filter({ hasText: title }).first();
    await row.hover();
    await row.getByRole("button", { name: /^Действия/ }).click();
    await page.getByRole("menuitem", { name: action, exact: true }).click();
  }

  const shown = (page: Page) => page.getByRole("dialog", { name: "Продолжить в терминале" });

  test("the menu of a chat gives the command for every member, and says what will happen", async ({ page, core, browserName }) => {
    await page.goto(`${core.url}/chats`);
    await act(page, "Подложка вкладки", "Продолжить в терминале: Codex");
    await expect(shown(page)).toContainText("там с того же места продолжит Codex, а сказанное появится и в этом чате.");
    await expect(shown(page)).toContainText("Если написать сюда, пока терминал открыт, здесь пойдёт копия.");
    const command = "cd '/Users/me/Projects/gorynych' && codex resume safari-codex-Основная-talk";
    await expect(shown(page).getByRole("code")).toHaveText(command);
    if (browserName === "chromium") {
      await expect(shown(page).getByRole("status")).toHaveText("Команда уже скопирована.");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(command);
    }
    await page.keyboard.press("Escape");
    // Alone in its chat it needs no name.
    await act(page, "Загрузка видео", "Продолжить в терминале");
    await expect(shown(page).getByRole("alert")).toHaveText("Claude здесь ещё не отвечал, продолжать в терминале нечего.");
  });

  test("a clipboard that refuses leaves the command to be read, and a Mac that does not answer is named", async ({ page, core }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined });
      document.execCommand = () => false;
    });
    await page.goto(`${core.url}/chats`);
    await act(page, "Подложка вкладки", "Продолжить в терминале: Claude");
    await expect(shown(page).getByRole("code")).toHaveText("cd '/Users/me/Projects/gorynych' && claude --resume safari-claude-Основная-talk");
    await expect(shown(page).getByRole("button", { name: "Скопировать команду" })).toBeVisible();
    await expect(shown(page).getByRole("status")).toHaveText("");
    await page.keyboard.press("Escape");
    await expect(shown(page)).toHaveCount(0);
    // While it is answering, or when its program has erased it, the Mac says so in whole sentences.
    core.failures.push({ request: "/terminal", how: "refuse", problem: "Агент сейчас отвечает. Забрать разговор в терминал можно, когда он закончит" });
    await act(page, "Подложка вкладки", "Продолжить в терминале: Claude");
    await expect(shown(page).getByRole("alert")).toHaveText("Агент сейчас отвечает. Забрать разговор в терминал можно, когда он закончит");
    await expect(shown(page).getByRole("code")).toHaveCount(0);
  });
});

test("rows stay under the pointer while terminals come and go, and the focus moves on from one that has gone", async ({ page, core, viewport }) => {
  test.skip(!isWide(viewport?.width), "a finger does not hover");
  await page.goto(`${core.url}/settings`);
  await open(page, "Почему сборка").hover();
  await page.mouse.move(120, 420, { steps: 3 });
  const before = await list(page).locator("[data-session]").allInnerTexts();
  core.terminals.put({ ...core.terminals.talks[0]!, id: "new", title: "А вот и новый", live: "working", at: new Date().toISOString() });
  core.terminals.set("build", { live: "working" });
  await expect(open(page, "Почему сборка").locator("[data-status]")).toHaveAttribute("data-status", "works");
  await page.waitForTimeout(200);
  const names = (all: string[]) => all.map((words) => words.split("\n")[0]);
  expect(names(await list(page).locator("[data-session]").allInnerTexts())).toEqual(names(before));
  await page.mouse.move(900, 400);
  await expect(open(page, "А вот и новый")).toBeVisible();

  await page.keyboard.press("Tab");
  await open(page, "А вот и новый").getByRole("button").focus();
  core.terminals.set("new", { live: undefined });
  await expect(open(page, "Почему сборка").getByRole("button")).toBeFocused();
});

test("on the page as well nothing runs from under the pointer, and a line keeps the focus when it finds another place", async ({
  page,
  core,
  viewport,
}) => {
  test.skip(!isWide(viewport?.width), "a finger does not hover");
  await page.goto(`${core.url}/sessions`);
  await expect(lines(page)).toHaveCount(10);
  await line(page, "Почему сборка").hover();
  await page.mouse.move(600, 420, { steps: 3 });
  core.terminals.put({ ...core.terminals.talks[0]!, id: "new", title: "А вот и новый", live: "working" });
  core.terminals.set("build", { live: "working" });
  await expect(line(page, "Почему сборка")).toContainText("работает");
  await page.waitForTimeout(200);
  await expect(lines(page).nth(2)).toContainText("Почему сборка");
  await page.mouse.move(100, 400);
  await expect(lines(page).nth(0)).toContainText("А вот и новый");

  await page.keyboard.press("Tab");
  const ends = line(page, "Почему сборка").getByRole("button").first();
  await ends.focus();
  core.terminals.set("build", { live: undefined, at: earlier(DAY) });
  // The first of yesterday, below the four that are open.
  await expect(lines(page).nth(4)).toContainText("Почему сборка");
  await expect(ends).toBeFocused();
});

test("many open terminals do not push the chats out, and the rest of them is one press away", async ({ page, core }) => {
  const [first] = core.terminals.talks;
  for (let place = 1; place <= 9; place += 1) {
    core.terminals.put({ ...first!, id: `one-more-${place}`, title: `Ещё терминал ${place}`, live: "idle", at: earlier(place * 60_000) });
  }
  core.state.accounts.push(account("claude/Третья"));
  await page.goto(core.url);
  const own = list(page).locator("section").filter({ has: page.getByRole("link", { name: "gorynych", exact: true }) });
  await expect(own.locator("[data-chat]")).toHaveCount(1);
  await expect(own.locator("[data-session]")).toHaveCount(5);
  await own.getByRole("link", { name: "Ещё 6 в терминале, проект gorynych" }).click();
  await expect(page).toHaveURL(`${core.url}/sessions?project=gorynych`);
  await expect(lines(page)).toHaveCount(12);
  // The day is a whole one ago, so that it is yesterday at any hour.
  expect(Date.now() - Date.parse(core.terminals.talks.find(({ id }) => id === "tokens")!.at)).toBeGreaterThan(DAY);
});
