import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { account, earlier } from "../mock/world.ts";
import { expect, isWide, test } from "./setup.ts";

// What whoever opens the app for the first time meets. On a phone the first page is the list of chats, and the form is there.

const main = (page: Page) => page.getByRole("main");
const who = (page: Page) =>
  main(page).getByRole("heading", { name: word("Горыныч собирает твоих агентов", "Gorynych brings your agents together") });
const newChat = (page: Page) => page.getByRole("heading", { level: 1, name: word("Новый чат", "New chat") });
/** The line above the field in the first chat. */
const row = (page: Page) => main(page).getByRole("region", { name: word("Знакомство", "First meeting"), exact: true });

/** A Mac on which nothing has been begun here, and the folders that were worked in from a terminal. */
function firstDay(core: MockCore, programs: string[], ...folders: string[]) {
  const accounts = programs.map((id) => core.state.accounts.find((one) => one.id === id)!);
  Object.assign(core.state, { projects: [], chats: [], settings: {}, accounts });
  core.terminals.talks.splice(0);
  for (const [place, name] of folders.entries()) {
    const at = earlier(place * 60_000);
    core.terminals.talks.push({ provider: "claude", accountId: "claude/own", id: name, title: name, folder: `/Users/me/Projects/${name}`, at, said: [] });
  }
}

test.beforeEach(({ viewport }) => {
  test.skip(!isWide(viewport?.width), "on a phone the first page is the list of chats");
});

test("three presses lead from an empty app to two answers side by side and one that checks the other", async ({ page, core }) => {
  firstDay(core, ["claude/own", "codex/own"], "shop", "blog");
  await page.goto(`${core.url}/`);
  await expect(who(page)).toBeVisible();
  // A head for each program there is, and of the one that is missing only the top.
  await expect(page.locator("[data-head-of]")).toHaveCount(3);
  await expect(page.locator("[data-head-of=claude]")).toHaveAttribute("data-status", "ready");
  await expect(page.locator("[data-head-of=antigravity]")).toHaveAttribute("data-status", "not_installed");

  await main(page).getByRole("button", { name: /^shop/ }).click();
  const field = main(page).getByRole("textbox", { name: word("Первый вопрос", "First question") });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(new RegExp(word("^Что это за проект", "^What is this project")));
  await main(page).getByRole("button", { name: word("Спросить", "Ask"), exact: true }).click();

  await expect(page).toHaveURL(/\/chat\//);
  expect(core.sent("POST /api/projects").at(-1)!.body).toEqual({ path: "/Users/me/Projects/shop" });
  const chat = core.state.chats.at(-1)!;
  expect(chat.members.map(({ accountId }) => accountId)).toEqual(["claude/own", "codex/own"]);
  await expect.poll(() => core.state.settings).toMatchObject({ meeting: chat.id, companion: "gorynych" });

  // While they answer nobody says anything beside that.
  await expect(page.locator("[data-companion=gorynych]")).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  for (const place of [0, 1]) {
    core.actor(chat.id, place).write("Магазин на React.");
    core.actor(chat.id, place).finish();
  }
  await row(page).getByRole("button", { name: word("Codex, проверь Claude", "Codex, check Claude") }).click();
  await expect.poll(() => core.sent(`POST /api/chats/${chat.id}/messages`).at(-1)?.body).toMatchObject({ to: [chat.members[1]!.id] });
  await expect(row(page)).toHaveCount(0);
  core.actor(chat.id, 1).write("Всё верно.");
  core.actor(chat.id, 1).finish();

  // And then the one who stands there anyway is introduced, once.
  await expect(row(page)).toContainText(word("Горыныч посидит тут", "Gorynych stays here"));
  await row(page).getByRole("button", { name: word("Хорошо", "Good"), exact: true }).click();
  await expect(row(page)).toHaveCount(0);
  await expect(page.locator("[data-companion=gorynych]")).toBeVisible();
  await expect.poll(() => core.state.settings.meeting).toBe("done");
});

test("one can leave at any moment, and it does not come back by itself", async ({ page, core }) => {
  firstDay(core, ["claude/own", "codex/own"], "shop");
  await page.goto(`${core.url}/`);
  await expect(who(page)).toBeVisible();
  await page.getByRole("button", { name: word("Пропустить", "Skip"), exact: true }).click();
  await expect(newChat(page)).toBeVisible();
  await expect.poll(() => core.state.settings.meeting).toBe("done");
  await page.reload();
  await expect(newChat(page)).toBeVisible();
  await expect(who(page)).toHaveCount(0);
  // Nobody was introduced, so nobody stands anywhere.
  expect(core.state.settings.companion).toBeUndefined();
});

test("one program is enough, and without any it says what to do for each", async ({ page, core }) => {
  firstDay(core, ["claude/own"], "shop");
  core.state.accounts = [account("claude/own", { status: "signed_out" }), account("codex/own", { status: "not_installed" })];
  await page.goto(`${core.url}/`);
  await expect(main(page)).toContainText(word("Хватит и одной программы", "One of them is enough"));
  await expect(main(page).getByRole("button", { name: word("Войти", "Sign in"), exact: true })).toBeVisible();
  const links = main(page).getByRole("link", { name: word("Поставить", "Get it"), exact: true });
  await expect(links).toHaveCount(2);
  for (const link of await links.all()) await expect(link).toHaveAttribute("href", /^https:\/\/(openai\.com|antigravity\.google)\//);
  await expect(main(page).getByRole("button", { name: /^shop/ })).toHaveCount(0);

  // It signs in, and the head comes all the way up.
  core.setAccount("claude/own", { status: "ready" });
  await expect(page.locator("[data-head-of=claude]")).toHaveAttribute("data-status", "ready");
  await main(page).getByRole("button", { name: /^shop/ }).click();
  await expect(main(page).getByRole("heading", { name: word("Спроси Claude", "Ask Claude") })).toBeVisible();
  await main(page).getByRole("button", { name: word("Спросить", "Ask"), exact: true }).click();
  await expect(page).toHaveURL(/\/chat\//);
  const chat = core.state.chats.at(-1)!;
  core.actor(chat.id).write("Магазин.");
  core.actor(chat.id).finish();
  // There is nobody to check, so it only says that there could be.
  await expect(row(page)).toContainText(word("Вдвоём они проверяют друг друга", "Two of them check each other"));
  await row(page).getByRole("button", { name: word("Потом", "Later"), exact: true }).click();
  await row(page).getByRole("button", { name: word("Убрать", "Send away"), exact: true }).click();
  await expect(row(page)).toHaveCount(0);
  await expect(page.locator("[data-companion]")).toHaveCount(0);
  await expect.poll(() => core.state.settings.meeting).toBe("done");
});

test("whoever has a chat or a project already sees the form as ever, and so does whoever wants a new chat", async ({ page, core }) => {
  await page.goto(`${core.url}/`);
  await expect(newChat(page)).toBeVisible();
  firstDay(core, ["claude/own"]);
  await page.goto(`${core.url}/new`);
  await expect(newChat(page)).toBeVisible();
  await expect(who(page)).toHaveCount(0);
  await page.goto(`${core.url}/`);
  await expect(who(page)).toBeVisible();
  // Nobody has worked anywhere, so a folder is chosen in the usual way.
  await expect(main(page).getByRole("button", { name: word("Выбрать папку", "Choose a folder") })).toBeVisible();
});
