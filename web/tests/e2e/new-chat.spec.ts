import { MockCore } from "../mock/core.ts";
import { manyProjects, world } from "../mock/world.ts";
import { openFolder, takeButton } from "./folder-steps.ts";
import { expect, isWide, PORT, test } from "./setup.ts";
import { boxOf, choose, lanes, messageBox, messages, setUp, stopSome } from "./steps.ts";

const firstWords = (page: import("@playwright/test").Page) => page.getByRole("textbox", { name: "С чего начать" });

test("two members with settings of their own answer at the same time, each in its own place", async ({
  page,
  core,
  viewport,
}) => {
  await page.goto(`${core.url}/new?project=studio-site`);
  await expect(page.getByRole("combobox", { name: "Проект" })).toHaveText("studio-site");

  // The last chat of this project had Claude twice and Antigravity. This one is for Claude and Codex.
  const member = (name: string) => page.getByRole("checkbox", { name });
  await expect(member("Claude Основная")).toBeChecked();
  await member("Claude Работа").uncheck();
  await member("Antigravity Основная").uncheck();
  await member("Codex Основная").check();

  await setUp(page, "Claude Основная");
  await expect(page.getByRole("combobox", { name: "Модель: Claude Основная" })).toHaveText("По умолчанию");
  await page.getByRole("combobox", { name: "Модель: Claude Основная" }).click();
  // The program has a name for its own choice too. It is the same one, so it stands there once.
  await expect(page.getByRole("option")).toHaveText([/^По умолчаниюOpus 5, а под нагрузкой/, /^Opus 5/, /^Sonnet 5/, /^Haiku 5/]);
  await page.getByRole("option", { name: "Sonnet 5" }).click();
  await setUp(page, "Codex Основная");
  await page.getByRole("combobox", { name: "Режим: Codex Основная" }).click();
  await expect(page.getByRole("option")).toHaveText([
    "Спрашивать обо всём",
    "Правит сам, команды спрашивает",
    "Решает сам",
    "Только план",
    "Как настроено в программе",
    "Без вопросов",
  ]);
  await page.getByRole("option", { name: "Только план" }).click();

  await firstWords(page).fill("Предложи порядок кейсов");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Предложи порядок кейсов" })).toBeVisible();

  const { body } = core.sent("POST /api/chats")[0]!;
  expect(body).toMatchObject({
    projectId: "studio-site",
    text: "Предложи порядок кейсов",
    members: [
      { accountId: "claude/own", model: "sonnet", mode: "auto" },
      { accountId: "codex/own", mode: "plan" },
    ],
  });

  const chat = core.state.chats.at(-1)!;
  const claude = core.actor(chat.id, 0);
  const codex = core.actor(chat.id, 1);
  claude.write("Сначала самый ");
  codex.write("Начать стоит с ");
  claude.write("сильный кейс.");
  codex.write("самого свежего.");
  await expect(lanes(page, "Claude")).toContainText("Сначала самый сильный кейс.");
  await expect(lanes(page, "Codex")).toContainText("Начать стоит с самого свежего.");
  await expect(lanes(page, "Claude")).not.toContainText("свежего");

  const left = await boxOf(lanes(page, "Claude"));
  const right = await boxOf(lanes(page, "Codex"));
  if (isWide(viewport?.width)) {
    expect(right.y).toBe(left.y);
    expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
    expect(right.width).toBeCloseTo(left.width, 0);
  } else {
    expect(right.x).toBe(left.x);
    expect(right.y).toBeGreaterThanOrEqual(left.y + left.height);
  }

  claude.finish();
  codex.finish();
  await expect(page.getByText("Пишет")).toHaveCount(0);
  await expect(lanes(page, "Claude")).toHaveCount(1);
  await expect(messages(page)).toHaveCount(1);
});

test("a member that begins at once is seen at work, though the answer to the request comes last", async ({ page, core }) => {
  core.onTurn = (member) => member.write("Уже пишу");
  await page.goto(`${core.url}/new?project=gorynych`);
  await firstWords(page).fill("Быстро");
  const answer = page.waitForResponse((response) => response.url().endsWith("/api/chats"));
  await page.getByRole("button", { name: "Начать чат" }).click();
  // The answer tells how it was before anybody had begun.
  expect((await (await answer).json()).members[0]).toMatchObject({ state: "idle", queued: 1 });

  await expect(page.getByRole("heading", { level: 1, name: "Быстро" })).toBeVisible();
  for (const name of ["Claude", "Codex"]) {
    await expect(lanes(page, name)).toContainText("Уже пишу");
    await expect(lanes(page, name)).toContainText("Пишет");
    await expect(page.getByRole("button", { name: `Остановить: ${name}` }).or(stopSome(page))).toBeVisible();
  }
});

test("the first project is added right there, and the chat begins in it", async ({ page, context }, info) => {
  const core = new MockCore({ ...world(), projects: [], chats: [], events: [] });
  await core.start(PORT + info.parallelIndex + 2);
  await context.addCookies([core.cookie]);
  await page.goto(`${core.url}/new`);
  await expect(page.getByText("Осталось выбрать проект")).toBeVisible();
  await expect(page.getByRole("button", { name: "Начать чат" })).toBeDisabled();

  await page.getByRole("button", { name: "Добавить проект" }).click();
  await openFolder(page, "Projects");
  await openFolder(page, "recipes");
  await takeButton(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Проект" })).toHaveText("recipes");
  await expect(page.getByText("Осталось отметить, кто участвует")).toBeVisible();

  await page.getByRole("checkbox", { name: "Codex Основная" }).check();
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(messageBox(page)).toBeVisible();
  expect(core.state.chats[0]).toMatchObject({ projectId: core.state.projects[0]!.id });
  await core.stop();
});

test("of many projects the lately used come first, and the rest are found by name", async ({ page, core, isMobile }) => {
  await page.goto(`${core.url}/new`);
  const project = page.getByRole("combobox", { name: "Проект", exact: true });
  const options = page.getByRole("option");
  // Three are seen at a glance: there is nothing to search in.
  await project.click();
  await expect(options).toHaveText([/^gorynych/, /^video-editor/, /^studio-site/]);
  await expect(page.getByRole("combobox", { name: "Найти проект" })).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(project).toHaveText("video-editor");
  await expect(options).toHaveCount(0);

  core.state.projects.push(...manyProjects());
  core.push({ type: "projects", projects: core.state.projects });
  await project.click();
  await expect(options).toHaveText([/^gorynych/, /^video-editor/, /^studio-site/, /^Аптека/, /^Блог/, /^Ёлка/, /^Календарь/, /^Музей/, /^Рецепты/]);
  await expect(page.getByRole("option", { selected: true })).toHaveText(/^video-editor/);
  const find = page.getByRole("combobox", { name: "Найти проект" });
  // The keyboard of a phone comes only when it is wanted.
  if (isMobile) await expect(find).not.toBeFocused();
  else await expect(find).toBeFocused();
  await find.fill("ракета");
  await expect(page.getByText("Такого проекта нет.")).toBeVisible();
  await find.fill("елка");
  await expect(options).toHaveText([/^Ёлка/]);
  await page.keyboard.press("Enter");
  await expect(project).toHaveText("Ёлка");

  // One that is not in the list yet is added from here.
  await project.click();
  await page.getByRole("button", { name: "Добавить проект" }).click();
  await openFolder(page, "Projects");
  await openFolder(page, "recipes");
  await takeButton(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(project).toHaveText("recipes");
});

test("the subscriptions with the most room come first, and a new one is added without losing the form", async ({
  page,
  core,
}) => {
  await page.goto(`${core.url}/new`);
  const rows = page.getByRole("region", { name: "Кто участвует" }).getByRole("listitem");
  await expect(rows).toHaveText([
    /^Antigravity Основная/,
    /^Codex Основная/,
    /^Claude Основная.*Больше места/,
    /^Claude Работа/,
    /^Codex Вторая.*Нужно войти/,
    "Добавить подписку",
  ]);
  await expect(page.getByText("Больше места")).toHaveCount(1);
  // The limits go on changing, and no row runs from under a finger.
  const limits = core.state.accounts.find(({ id }) => id === "antigravity/own")!.limits.map((one) => ({ ...one, used: 99 }));
  core.setAccount("antigravity/own", { limits });
  await expect(rows.first()).toContainText("99%");
  await expect(rows.first()).toContainText("Antigravity");

  await firstWords(page).fill("Не потеряйся");
  await page.getByRole("checkbox", { name: "Claude Работа" }).check();
  await page.getByRole("button", { name: "Добавить подписку" }).click();
  const dialog = page.getByRole("dialog", { name: "Добавить подписку" });
  await expect(dialog.getByRole("radio", { name: "Claude" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Antigravity" })).toBeDisabled();
  await expect(dialog.getByRole("radio", { name: "Antigravity" })).toHaveAccessibleDescription(
    "Второй аккаунт пока добавить нельзя.",
  );
  await dialog.getByText("Codex").click();
  await dialog.getByLabel("Как его назвать").fill("Учёба");
  await dialog.getByRole("button", { name: "Добавить и войти" }).click();
  await expect(page.getByRole("dialog", { name: "Вход: Codex Учёба" })).toBeVisible();
  expect(core.sent("POST /api/accounts")[0]!.body).toEqual({ provider: "codex", name: "Учёба" });
  await expect.poll(() => core.logins.length).toBe(1);
  core.setAccount("codex/Учёба", { status: "ready", email: "study@example.com" });
  core.setLogin(core.logins[0]!.id, { step: "done" });
  await page.getByRole("button", { name: "Готово" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(4);
  await expect(page.getByRole("checkbox", { name: "Codex Учёба" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Claude Работа" })).toBeChecked();
  await expect(firstWords(page)).toHaveValue("Не потеряйся");
  // Whoever is new stands at the end, before the way to add one more.
  await expect(rows.nth(5)).toHaveText(/^Codex Учёба/);
  // The mark can be taken away again, and does not come back by itself.
  await page.getByRole("checkbox", { name: "Codex Учёба" }).uncheck();
  core.setAccount("codex/Учёба", { plan: "Plus" });
  await expect(rows.nth(5)).toContainText("Plus");
  await expect(page.getByRole("checkbox", { name: "Codex Учёба" })).not.toBeChecked();
});

test("a signed-out subscription is seen, and after signing in it can be chosen", async ({ page, core }) => {
  await page.goto(`${core.url}/new`);
  await firstWords(page).fill("Не потеряйся");
  await expect(page.getByRole("checkbox", { name: "Codex Вторая" })).toHaveCount(0);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.getByRole("dialog", { name: "Вход: Codex Вторая" })).toBeVisible();
  await expect.poll(() => core.logins.length).toBe(1);

  core.setLogin(core.logins[0]!.id, { step: "done" });
  core.setAccount("codex/Вторая", { status: "ready" });
  await page.getByRole("button", { name: "Готово" }).click();
  // Whoever has been signed in from here is wanted here.
  await expect(page.getByRole("checkbox", { name: "Codex Вторая" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Codex Основная" })).toBeChecked();
  await expect(firstWords(page)).toHaveValue("Не потеряйся");
});

test("a chat whose answer got lost is not created twice", async ({ page, core }) => {
  const before = core.state.chats.length;
  core.failures.push({ request: "POST /api/chats", how: "lose" });
  await page.goto(`${core.url}/new`);
  await firstWords(page).fill("Один раз");
  // The Mac has the words already, and ends them together with the chat that comes of them.
  await expect.poll(() => core.state.begun).toHaveLength(1);
  const start = page.getByRole("button", { name: "Начать чат" });
  await start.click();
  await expect(page.getByRole("alert").getByText("Нет связи с Mac.")).toBeVisible();
  await expect(firstWords(page)).toHaveValue("Один раз");
  await start.click();
  await expect(page.getByRole("heading", { level: 1, name: "Один раз" })).toBeVisible();
  expect(core.state.chats).toHaveLength(before + 1);
  const [first, second] = core.sent("POST /api/chats");
  expect(second!.body.key).toBe(first!.body.key);
  await expect.poll(() => core.state.begun, "nothing of it is left as a draft").toEqual([]);
});

test("nothing is remembered in the browser", async ({ page, context, core }) => {
  await page.goto(`${core.url}/new`);
  await page.getByRole("checkbox", { name: "Claude Работа" }).check();
  await firstWords(page).fill("Черновик");
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).fill("Ещё один");
  const kept = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookies: document.cookie,
    databases: (await indexedDB.databases()).length,
  }));
  expect(kept).toEqual({ local: 0, session: 0, cookies: "", databases: 0 });
  expect((await context.cookies()).map(({ name }) => name)).toEqual(["gorynych"]);
});

test("a new chat is one line for each member, and only what is not as usual is told there", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  const line = (name: string) => page.getByRole("listitem").filter({ has: page.getByRole("checkbox", { name }) });
  const [claude, codex] = [line("Claude Основная"), line("Codex Основная")];
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await expect(page.getByRole("combobox", { name: /^(Роль|Модель|Режим)/ })).toHaveCount(0);
  // Whoever is chosen takes hardly more room than anybody else.
  const [chosen, other] = [await boxOf(claude), await boxOf(line("Claude Работа"))];
  expect(chosen.height - other.height).toBeLessThan(24);
  await expect(claude).not.toContainText("Решает сам");

  await setUp(page, "Codex Основная");
  await choose(page, "Роль: Codex Основная", "Планировщик");
  await choose(page, "Модель: Codex Основная", "GPT-6 Codex");
  const button = page.getByRole("button", { name: "Настроить: Codex Основная" });
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  // A planner has another mode than the others, so now each says its own.
  await expect(codex).toContainText("Планировщик, GPT-6 Codex, Только план");
  await expect(claude).toContainText("Решает сам");
  await expect(page.getByRole("checkbox", { name: "Codex Основная" })).toHaveAccessibleDescription(/Планировщик, GPT-6 Codex, Только план$/);
  // Said for all of them by the button under the message, it is not said by each.
  await page.getByRole("button", { name: "Режимы разные" }).click();
  await page.getByRole("menuitemradio", { name: "Спрашивать обо всём" }).click();
  await expect(codex).not.toContainText("Спрашивает");
  await expect(codex).toContainText("Планировщик, GPT-6 Codex");
  // Taken out, it has nothing to be set up.
  await page.getByRole("checkbox", { name: "Codex Основная" }).uncheck();
  await expect(button).toHaveCount(0);
});

test("a new chat begins in the project that one is in, and not in that of the freshest chat", async ({ page, core, viewport }) => {
  const project = page.getByRole("combobox", { name: "Проект", exact: true });
  /** Its name goes on when something was begun there. */
  const button = page.getByRole("complementary").getByRole("link", { name: /^Новый чат([. ]*Есть черновик)?$/ });
  const begin = async () => {
    if (isWide(viewport?.width)) await button.click();
    else await page.evaluate(() => history.pushState(null, "", "/new"));
  };
  await page.goto(`${core.url}/chat/cases`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Тексты для трёх кейсов на сайт");
  await begin();
  await expect(project).toHaveText("studio-site");

  // Somebody who means another one says so, and is believed also after a look at something else.
  await project.click();
  await page.getByRole("option", { name: "video-editor" }).click();
  await expect(project).toHaveText("video-editor");
  await page.goBack();
  await begin();
  await expect(project).toHaveText("video-editor");

  // In another chat they mean that one again, unless the task is written already.
  await page.evaluate(() => history.pushState(null, "", "/chat/safari"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Подложка вкладки растягивается в Safari");
  await begin();
  await expect(project).toHaveText("gorynych");
  await firstWords(page).fill("Почини меню");
  await expect(project).toHaveText("gorynych");
  await page.evaluate(() => history.pushState(null, "", "/chat/cases"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Тексты для трёх кейсов на сайт");
  await begin();
  await expect(firstWords(page)).toHaveValue("Почини меню");
  await expect(project).toHaveText("gorynych");
  await page.getByRole("button", { name: "Начать чат" }).click();
  // Looking at the other chats was told to the Mac as well, under addresses that begin in the same way.
  const begun = () => core.sent("POST /api/chats").find(({ path }) => path === "/api/chats")?.body;
  await expect.poll(begun).toMatchObject({ projectId: "gorynych", text: "Почини меню" });
});
