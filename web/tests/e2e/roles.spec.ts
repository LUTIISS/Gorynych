import type { Locator, Page } from "@playwright/test";
import { crew } from "../mock/world.ts";
import { expect, isWide, test } from "./setup.ts";
import { choose as pick, lanes, messageBox, send, setUp } from "./steps.ts";

const combo = (page: Page, name: string) => page.getByRole("combobox", { name, exact: true });
const roleDialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

test("a part brings its mode, a mode chosen by hand stays, and the chat begins with both", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  const [role, mode] = ["Роль: Claude Основная", "Режим: Claude Основная"];
  await setUp(page, "Claude Основная");
  await expect(combo(page, role)).toHaveText("Без роли");
  await pick(page, role, "Планировщик");
  await expect(combo(page, mode)).toHaveText("Только план");
  await pick(page, role, "Без роли");
  await expect(combo(page, mode)).toHaveText("Решает сам");
  await pick(page, role, "Планировщик");
  await pick(page, mode, "Спрашивать обо всём");
  await pick(page, role, "Исполнитель");
  await expect(combo(page, mode)).toHaveText("Спрашивать обо всём");

  await page.getByRole("checkbox", { name: "Codex Основная" }).uncheck();
  await page.getByRole("textbox", { name: "С чего начать" }).fill("Почини загрузку");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(messageBox(page)).toBeVisible();
  expect(core.sent("POST /api/chats")[0]!.body).toMatchObject({
    members: [{ accountId: "claude/own", mode: "ask", role: "maker" }],
    text: "Почини загрузку",
  });
  await expect(lanes(page, "Claude").getByText("Исполнитель")).toBeVisible();
});

test("a new part is written on the way and is played at once, and a text that was begun is not lost", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari?open=settings`);
  await pick(page, "Роль: Codex Основная", "Новая роль");
  const dialog = roleDialog(page, "Новая роль");
  await dialog.getByRole("textbox", { name: "Название" }).fill("Редактор");
  await dialog.getByRole("textbox", { name: "За что отвечает и как работает" }).fill("Читай тексты вслух.");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await pick(page, "Роль: Codex Основная", "Новая роль");
  await expect(dialog.getByText("Это ещё не сохранено.")).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Название" })).toHaveValue("Редактор");
  core.failures.push({ request: "POST /api/roles", how: "refuse", problem: "Назови роль, до 40 знаков" });
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Назови роль, до 40 знаков");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(combo(page, "Роль: Codex Основная")).toHaveText("Редактор");
  await expect.poll(() => core.chat("safari").members[1]!.role).toBe(core.state.roles.at(-1)!.id);
  expect(core.state.roles.at(-1)).toMatchObject({ name: "Редактор", words: "Читай тексты вслух." });
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(lanes(page, "Codex").first().getByText("Редактор")).toBeVisible();
});

test("a part written in a new chat is saved without beginning the chat", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await page.getByRole("textbox", { name: "С чего начать" }).fill("Ещё не готово");
  await setUp(page, "Codex Основная");
  await pick(page, "Роль: Codex Основная", "Новая роль");
  const dialog = roleDialog(page, "Новая роль");
  await dialog.getByRole("textbox", { name: "Название" }).fill("Редактор");
  await dialog.getByRole("textbox", { name: "За что отвечает и как работает" }).fill("Читай тексты вслух.");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(combo(page, "Роль: Codex Основная")).toHaveText("Редактор");
  await expect(page).toHaveURL(/\/new/);
  expect(core.sent("POST /api/chats")).toHaveLength(0);
});

test("a part that was thrown away on another device is not asked for any more", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await setUp(page, "Claude Основная");
  await pick(page, "Роль: Claude Основная", "Дизайнер");
  core.state.roles = core.state.roles.filter(({ id }) => id !== "designer");
  core.push({ type: "roles", roles: core.state.roles });
  await expect(combo(page, "Роль: Claude Основная")).toHaveText("Без роли");
  await page.getByRole("textbox", { name: "С чего начать" }).fill("Начали");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(lanes(page, "Claude")).toBeVisible();
  expect(JSON.stringify(core.sent("POST /api/chats")[0]!.body)).not.toContain("designer");
});

test("in the settings a part is changed for everybody who plays it, and thrown away with a question only if somebody does", async ({
  page,
  core,
}) => {
  crew(core);
  await page.goto(`${core.url}/settings/roles`);
  const list = page.getByRole("list", { name: "Роли", exact: true });
  await expect(list.getByRole("button")).toHaveText([/^Исполнитель/, /^Проверяющий/, /^Планировщик/, /^Дизайнер/]);
  await list.getByRole("button", { name: /^Исполнитель/ }).click();
  const maker = roleDialog(page, "Исполнитель");
  await maker.getByRole("textbox", { name: "Название" }).fill("Мастер");
  await maker.getByRole("combobox", { name: "С каким режимом начинать" }).click();
  await page.getByRole("option", { name: "Правит сам, команды спрашивает" }).click();
  await maker.getByRole("button", { name: "Сохранить" }).click();
  await expect(list.getByRole("button").first()).toContainText("Мастер");
  expect(core.state.roles[0]).toMatchObject({ id: "maker", name: "Мастер", mode: "edits" });

  await list.getByRole("button", { name: /^Мастер/ }).click();
  await roleDialog(page, "Мастер").getByRole("button", { name: "Удалить роль" }).click();
  const question = page.getByRole("alertdialog", { name: "Удалить роль «Мастер»?" });
  await expect(question).toContainText("Её играет 1 участник. Он останется в чате без роли.");
  await question.getByRole("button", { name: "Удалить" }).click();
  await expect(list.getByRole("button")).toHaveCount(3);
  await expect.poll(() => core.chat("crew").members[0]!.role).toBeUndefined();

  // Nobody is a designer, so nothing is asked, and there is a way back to the very same part.
  await list.getByRole("button", { name: /^Дизайнер/ }).click();
  await roleDialog(page, "Дизайнер").getByRole("button", { name: "Удалить роль" }).click();
  await expect(list.getByRole("button")).toHaveCount(2);
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(list.getByRole("button", { name: /^Дизайнер/ })).toBeVisible();
  expect(core.state.roles.at(-1)!.id).toBe("designer");
});

const wish = (page: Page, name = "Кто тебе нужен?") => page.getByRole("textbox", { name, exact: true });
const nameOf = (dialog: Locator) => dialog.getByRole("textbox", { name: "Название" });
const wordsOf = (dialog: Locator) => dialog.getByRole("textbox", { name: "За что отвечает и как работает" });

test("one sentence is enough for a new part: a model writes it, changes it when asked, and the person can go back", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await setUp(page, "Claude Основная");
  await pick(page, "Роль: Claude Основная", "Новая роль");
  const dialog = roleDialog(page, "Новая роль");
  await wish(page).fill("Не больше гигабайта");
  // In this form Enter would otherwise keep a part that has no words yet.
  await wish(page).press("Enter");
  await expect(nameOf(dialog)).toHaveValue("Ловец утечек");
  await expect(wordsOf(dialog)).toHaveValue("Следи, чтобы память не росла. Не больше гигабайта");
  await expect(dialog.getByRole("status")).toHaveText("Готово. Прочитай новый текст и поправь, что не так.");
  expect(core.sent("POST /api/roles/sketch")[0]!.body).toEqual({ wish: "Не больше гигабайта" });

  await nameOf(dialog).fill("Сторож памяти");
  await wish(page, "Что поменять?").fill("Пиши коротко.");
  await dialog.getByRole("button", { name: "Переписать" }).click();
  await expect(wordsOf(dialog)).toHaveValue("Следи, чтобы память не росла. Не больше гигабайта Пиши коротко.");
  expect(core.sent("POST /api/roles/sketch")[1]!.body).toMatchObject({ now: { name: "Сторож памяти", mode: "auto" } });
  await dialog.getByRole("button", { name: "Вернуть как было" }).click();
  await expect(wordsOf(dialog)).toHaveValue("Следи, чтобы память не росла. Не больше гигабайта");
  await expect(nameOf(dialog)).toHaveValue("Сторож памяти");

  expect(core.sent("POST /api/roles").filter(({ path }) => path === "/api/roles"), "nothing is kept before the person has read it").toHaveLength(0);
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(combo(page, "Роль: Claude Основная")).toHaveText("Сторож памяти");
  await expect(combo(page, "Режим: Claude Основная")).toHaveText("Решает сам");
});

test("a sentence stays when no model could write, and what one writes behind a closed form is there later", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/roles`);
  await page.getByRole("button", { name: "Новая роль" }).click();
  const dialog = roleDialog(page, "Новая роль");
  await wish(page).fill("Не больше гигабайта");
  core.failures.push({ request: "POST /api/roles/sketch", how: "refuse", problem: "Лимит кончился." });
  await dialog.getByRole("button", { name: "Написать роль" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Лимит кончился.");
  await expect(wish(page)).toHaveValue("Не больше гигабайта");

  const letGo = core.hold("POST /api/roles/sketch");
  await dialog.getByRole("button", { name: "Написать роль" }).click();
  await expect(dialog.getByRole("button", { name: "Пишу…" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const written = page.waitForResponse("**/api/roles/sketch");
  letGo();
  await written;
  await page.getByRole("button", { name: "Новая роль" }).click();
  await expect(nameOf(dialog)).toHaveValue("Ловец утечек");
  await expect(dialog.getByText("Это ещё не сохранено.")).toBeVisible();
});

test("a part that is ready is read and taken, and one more is thought of for what the person does", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/roles`);
  const mine = page.getByRole("list", { name: "Роли", exact: true });
  const toTake = page.getByRole("list", { name: "Готовые роли" });
  await expect(toTake).toBeVisible();
  const before = await toTake.getByRole("button").count();
  await toTake.getByRole("button", { name: /^Скептик/ }).click();
  const skeptic = roleDialog(page, "Скептик");
  await expect(wordsOf(skeptic)).toHaveValue(/^Ищи, почему это не сработает/);
  await skeptic.getByRole("button", { name: "Взять" }).click();
  await expect(mine.getByRole("button").last()).toContainText("Скептик");
  await expect(toTake.getByRole("button")).toHaveCount(before - 1);
  await expect(page.getByText("«Скептик» теперь в списке ролей")).toBeVisible();
  expect(core.state.roles.at(-1)).toMatchObject({ name: "Скептик", mode: "plan" });

  await page.getByRole("button", { name: "Придумать под мои дела" }).click();
  await expect(toTake.getByRole("button").first()).toContainText("Хранитель токенов");
  await expect(toTake.getByRole("button").first()).toContainText("Ты часто правишь отступы в gorynych");
  await toTake.getByRole("button").first().click();
  const keeper = roleDialog(page, "Хранитель токенов");
  await wordsOf(keeper).fill("Цвета и отступы только из шкалы.");
  await keeper.getByRole("button", { name: "Взять" }).click();
  await expect(mine.getByRole("button").last()).toContainText("Цвета и отступы только из шкалы.");
  await expect(toTake.getByRole("button").first()).not.toContainText("Хранитель токенов");
});

test("the names of ready parts stand over an empty form and fill it", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari?open=settings`);
  await pick(page, "Роль: Codex Основная", "Новая роль");
  const dialog = roleDialog(page, "Новая роль");
  const names = dialog.getByRole("region", { name: "Или возьми готовую" });
  await expect(names.getByRole("button")).toHaveCount(7);
  await names.getByRole("button", { name: /^Ещё/ }).click();
  await names.getByRole("button", { name: "Наставник" }).click();
  await expect(nameOf(dialog)).toHaveValue("Наставник");
  await expect(names).toHaveCount(0);
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(combo(page, "Роль: Codex Основная")).toHaveText("Наставник");
});

test("a new chat with a check gives the task only to those who are checked", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  // The part alone switches nothing on.
  await setUp(page, "Codex Основная");
  await pick(page, "Роль: Codex Основная", "Проверяющий");
  await expect(combo(page, "Кто проверяет")).toHaveText("Никто");
  const others = page.getByRole("switch", { name: /^Проверять остальных/ });
  await expect(others).not.toBeChecked();
  await others.click();
  await expect(combo(page, "Кто проверяет")).toHaveText("Codex Основная");
  await expect(combo(page, "Сколько раз")).toHaveText("До 2 кругов");
  await pick(page, "Сколько раз", "До 4 кругов");
  await page.getByRole("textbox", { name: "С чего начать" }).fill("Почини загрузку");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(lanes(page, "Claude")).toBeVisible();
  await expect(lanes(page, "Codex")).toHaveCount(0);
  const created = core.state.chats.at(-1)!;
  const [claude, codex] = (["claude", "codex"] as const).map((one) => created.members.find(({ provider }) => provider === one));
  expect(created.check).toEqual({ by: codex!.id, rounds: 4 });
  expect(core.sent("/messages")[0]!.body).toMatchObject({ text: "Почини загрузку", to: [claude!.id] });

  // The next chat of this project begins with the same crew.
  await page.goto(`${core.url}/new?project=gorynych`);
  await setUp(page, "Codex Основная");
  await expect(combo(page, "Роль: Codex Основная")).toHaveText("Проверяющий");
  await expect(others).toBeChecked();
  await pick(page, "Кто проверяет", "Никто");
  await expect(others).not.toBeChecked();
});

test("work begins also when the check could not be switched on, and it says so", async ({ page, core }) => {
  await page.goto(`${core.url}/new?project=gorynych`);
  await pick(page, "Кто проверяет", "Codex Основная");
  core.failures.push({ request: "PATCH /api/chats", how: "refuse", problem: "Хранилище занято." });
  await page.getByRole("textbox", { name: "С чего начать" }).fill("Почини загрузку");
  await page.getByRole("button", { name: "Начать чат" }).click();
  await expect(page.getByText("Проверка не включилась. Хранилище занято.")).toBeVisible();
  await expect(lanes(page, "Claude")).toBeVisible();
  expect((core.sent("/messages")[0]!.body as { to: string[] }).to).toHaveLength(1);
});

test("one checks the others by itself, and the whole way can be read: who is done, what was found, what came of it", async ({
  page,
  core,
  viewport,
}) => {
  await page.goto(`${core.url}/chat/safari?open=settings`);
  await pick(page, "Кто проверяет", "Codex");
  await page.getByRole("button", { name: "Закрыть" }).click();
  const chips = page.getByRole("group", { name: "Кто ответит" });
  await expect(chips.getByRole("button", { name: "Codex проверяет" })).toHaveAttribute("aria-pressed", "false");
  await expect(messageBox(page)).toHaveAttribute("placeholder", "Сообщение для Claude");
  const [claude, codex] = [core.actor("safari", 0), core.actor("safari", 1)];
  const works = page.getByRole("complementary").locator("[data-chat=safari] [data-status]");
  const marks: (string | null)[] = [];
  const look = async () => {
    if (isWide(viewport?.width)) marks.push(await works.getAttribute("data-status"));
  };

  await send(page, "Почини подложку");
  await expect(lanes(page, "Claude").last()).toContainText("Думает");
  await look();
  claude.say("Починил.");
  claude.finish();
  const check = page.getByRole("button", { name: "Claude закончил, Codex проверяет", exact: true });
  await expect(check).toBeVisible();
  await look();
  await check.click();
  await expect(page.getByRole("region", { name: "Что сказано программе" })).toContainText("Check the work");
  await check.click();

  codex.say("Смотрю.");
  codex.say("Доработать\n\n1. Нет теста");
  const judged = lanes(page, "Codex").last();
  // Until the answer is over, the word is only a word.
  await expect(judged.getByRole("paragraph").filter({ hasText: "Доработать" })).toBeVisible();
  codex.finish();
  await expect(judged.getByRole("banner").or(judged.locator("header"))).toContainText("Доработать");
  await expect(judged.locator(".prose")).toHaveText(["Смотрю.", "Нет теста"]);
  await expect(page.getByRole("button", { name: "Codex вернул на доработку, круг 2 из 2" })).toBeVisible();
  await look();
  claude.say("Написал тест.");
  claude.finish();
  await expect(page.getByRole("button", { name: "Claude закончил, Codex проверяет, круг 2 из 2" })).toBeVisible();
  codex.say("**Доработать**\n\n1. Тест не падает");
  codex.finish();
  const last = lanes(page, "Codex").last();
  await expect(last).toContainText("Круги закончились, дальше решаешь ты.");
  // Said once, at the end. In the middle of the chat it would be nobody's business any more.
  await send(page, "Тогда оставим так");
  await expect(page.getByText("Круги закончились")).toHaveCount(0);
  claude.finish();
  if (isWide(viewport?.width)) {
    expect(marks).toEqual(["works", "works", "works"]);
  }
});

test("the one who checks can be asked for one message, and then only checks again", async ({ page, core }) => {
  const { id, members } = crew(core);
  const [claude, codex] = members;
  await page.goto(`${core.url}/chat/${id}`);
  const chip = (name: string) => page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name, exact: true });
  await expect(chip("Claude")).toHaveAttribute("aria-pressed", "true");
  await chip("Codex проверяет").click();
  await expect(chip("Codex")).toHaveAttribute("aria-pressed", "true");
  await chip("Claude").click();
  await expect(messageBox(page)).toHaveAttribute("placeholder", "Сообщение для Codex");
  await send(page, "Что ещё могло сломаться?");
  await expect(chip("Codex проверяет")).toHaveAttribute("aria-pressed", "false");
  await send(page, "Добавь номера страниц");
  await expect.poll(() => core.sent("/messages").map(({ body }) => (body as { to: string[] }).to)).toEqual([[codex!.id], [claude!.id]]);
});

test("when only the one who checks is left, the chat can still be talked to", async ({ page, core }) => {
  const { id, members } = crew(core);
  await page.goto(`${core.url}/chat/${id}?open=settings`);
  await page.getByRole("button", { name: "Убрать из чата: Claude Основная" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Убрать" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Закрыть" }).click();
  await expect(messageBox(page)).toHaveAttribute("placeholder", "Сообщение для Codex");
  await send(page, "Дальше ты сам");
  await expect.poll(() => core.sent("/messages").map(({ body }) => (body as { to: string[] }).to)).toEqual([[members[1]!.id]]);
});

test("a check in another chat is named in the list, and for those who listen", async ({ page, core }) => {
  const { id } = crew(core, true);
  await page.goto(`${core.url}/chats`);
  const row = page.getByRole("main").locator(`[data-chat=${id}]`);
  await expect(row).toContainText("Claude работает");
  core.actor(id, 0).finish();
  await expect(row).toContainText("Codex проверяет");
  await expect(row.locator("[data-status]")).toHaveAttribute("data-status", "works");
  await page.goto(`${core.url}/chat/${id}`);
  await expect(lanes(page, "Codex").last()).toContainText("Думает");
  core.actor(id, 1).say("Доработать\n1. Опечатка");
  core.actor(id, 1).finish();
  const voice = page.locator("p[aria-live=polite].sr-only");
  await expect(voice).toHaveText("Codex вернул на доработку, круг 2 из 3");
  core.actor(id, 0).finish();
  await expect(voice).toHaveText("Claude закончил, Codex проверяет, круг 2 из 3");
});
