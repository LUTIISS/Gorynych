import { MockCore } from "../mock/core.ts";
import { world } from "../mock/world.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf, lanes, messageBox, messages } from "./steps.ts";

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

  await page.getByRole("combobox", { name: "Модель: Claude Основная" }).click();
  await page.getByRole("option", { name: "Sonnet 5" }).click();
  await page.getByRole("combobox", { name: "Режим: Codex Основная" }).click();
  await expect(page.getByRole("option")).toHaveText([
    "Как настроено в программе",
    "Спрашивать обо всём",
    "Правит сам, команды спрашивает",
    "Решает сам",
    "Только план",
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
      { accountId: "claude/own", model: "sonnet", mode: "program" },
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
  await page.goto(`${core.url}/new?project=shtab`);
  await firstWords(page).fill("Быстро");
  const answer = page.waitForResponse((response) => response.url().endsWith("/api/chats"));
  await page.getByRole("button", { name: "Начать чат" }).click();
  // The answer tells how it was before anybody had begun.
  expect((await (await answer).json()).members[0]).toMatchObject({ state: "idle", queued: 1 });

  await expect(page.getByRole("heading", { level: 1, name: "Быстро" })).toBeVisible();
  for (const name of ["Claude", "Codex"]) {
    await expect(lanes(page, name)).toContainText("Уже пишу");
    await expect(lanes(page, name)).toContainText("Пишет");
    await expect(page.getByRole("button", { name: `Остановить: ${name}` })).toBeVisible();
  }
});

test("the first project is added right there, and the chat begins in it", async ({ page, context }, info) => {
  const core = new MockCore({ ...world(), projects: [], chats: [], events: [] });
  await core.start(5290 + info.parallelIndex + 2);
  await context.addCookies([core.cookie]);
  await page.goto(`${core.url}/new`);
  await expect(page.getByText("Осталось выбрать проект")).toBeVisible();
  await expect(page.getByRole("button", { name: "Начать чат" })).toBeDisabled();

  await page.getByRole("button", { name: "Добавить проект" }).click();
  await page.getByRole("button", { name: "Открыть папку Projects" }).click();
  await page.getByRole("button", { name: "Добавить проект recipes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Проект" })).toHaveText("recipes");
  await expect(page.getByText("Осталось отметить, кто участвует")).toBeVisible();

  await page.getByRole("checkbox", { name: "Codex Основная" }).check();
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(messageBox(page)).toBeVisible();
  expect(core.state.chats[0]).toMatchObject({ projectId: core.state.projects[0]!.id });
  await core.stop();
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
  await page.getByRole("checkbox", { name: "Codex Вторая" }).check();
  await expect(firstWords(page)).toHaveValue("Не потеряйся");
});

test("a chat whose answer got lost is not created twice", async ({ page, core }) => {
  const before = core.state.chats.length;
  core.failures.push({ request: "POST /api/chats", how: "lose" });
  await page.goto(`${core.url}/new`);
  await firstWords(page).fill("Один раз");
  const start = page.getByRole("button", { name: "Начать чат" });
  await start.click();
  await expect(page.getByRole("alert").getByText("Нет связи с Mac.")).toBeVisible();
  await expect(firstWords(page)).toHaveValue("Один раз");
  await start.click();
  await expect(page.getByRole("heading", { level: 1, name: "Один раз" })).toBeVisible();
  expect(core.state.chats).toHaveLength(before + 1);
  const [first, second] = core.sent("POST /api/chats");
  expect(second!.body.key).toBe(first!.body.key);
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
  expect((await context.cookies()).map(({ name }) => name)).toEqual(["shtab"]);
});
