import type { Page } from "@playwright/test";
import { inTeam } from "../mock/from-above.ts";
import { expect, isWide, test } from "./setup.ts";

const LINK = "https://gorynych.tail1.ts.net/connect#0123456789abcdef0123456789abcdef01234567";
const search = (page: Page) => page.getByRole("dialog", { name: "Поиск" });
const field = (page: Page) => search(page).getByRole("combobox");
const options = (page: Page) => search(page).getByRole("option");
const notice = (page: Page) => page.locator("[data-notices]");
const firstWords = (page: Page) => page.getByRole("textbox", { name: "С чего начать" });

test("the search knows what a link leads to, and Enter does it", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari?open=search`);
  await field(page).fill(LINK);
  await expect(options(page)).toHaveCount(1);
  await expect(options(page)).toContainText("Подключить Mac по этой ссылке");
  // It opens a door once, so it does not get into the address of the page, and nobody looks for it in the conversations.
  await page.waitForTimeout(700);
  expect(page.url()).not.toContain("connect");
  expect(core.requests.filter(({ path }) => path.includes("connect"))).toEqual([]);
  await field(page).press("Enter");
  await expect(notice(page)).toContainText("Подключено: Mac mini.");
  expect(core.sent("POST /api/macs").map(({ body }) => body.link)).toEqual([LINK]);
});

test("a link that was pasted before the rest of the search had come is not lost, and its code stands nowhere but in the field", async ({ page, core }) => {
  let letGo = () => {};
  const held = new Promise<void>((go) => (letGo = go));
  await page.route(/\/assets\/places-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`${core.url}/chat/safari?open=search`, { waitUntil: "commit" });
  await search(page).getByRole("searchbox").fill(LINK);
  await page.waitForTimeout(400);
  expect(page.url()).not.toContain("connect");
  letGo();
  await expect(field(page)).toHaveValue(LINK);
  await expect(options(page)).toContainText("Подключить Mac по этой ссылке");
  expect(page.url()).not.toContain("connect");
});

test("a chat of another Mac opens by its own address", async ({ page, core }) => {
  core.there.add();
  await page.goto(`${core.url}/chat/safari?open=search`);
  await field(page).fill("https://gorynych.tail1.ts.net/chat/draft");
  await options(page).filter({ hasText: "Открыть чат «Черновик про змей»" }).click();
  await expect(page).toHaveURL(`${core.url}/chat/~mini~draft`);
  await page.goto(`${core.url}/chat/safari?open=search`);
  await field(page).fill("https://gorynych.elsewhere.ts.net/chat/draft");
  await expect(options(page)).toContainText("Подключить другой Mac");
});

test("a session at claude.ai cannot be drawn in, and it is said what works instead", async ({ page, core, context, browserName }) => {
  await page.goto(`${core.url}/new`);
  const words = firstWords(page);
  await words.fill("https://claude.ai/code/session_01HJKL?from=cli");
  const card = page.getByRole("main").getByRole("status").filter({ hasText: "Это сессия Claude Code на claude.ai." });
  await expect(card).toContainText("Сессию с другого Mac (Remote Control) так не забрать");
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await card.getByRole("button", { name: "Скопировать команду" }).click();
  await expect(notice(page)).toContainText("Команда скопирована");
  if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("claude --teleport session_01HJKL");
  await expect(words).toHaveValue("");
});

test("an issue of GitHub is read here, and in the field of a new chat its link is only words", async ({ page, core, viewport }) => {
  const link = "https://github.com/example/gorynych/issues/18";
  inTeam(core);
  await page.goto(`${core.url}/chats`);
  if (isWide(viewport?.width)) {
    await page.getByRole("main").getByRole("searchbox").fill(link);
    await page.getByRole("main").getByRole("button", { name: "Открыть задачу example/gorynych #18" }).click();
  } else {
    await page.goto(`${core.url}/chats?open=search`);
    await field(page).fill(link);
    await options(page).click();
  }
  await expect(page.getByRole("dialog").getByText("Когда переключаешь вкладки лимитов")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("for")).toBe("github.com/example/gorynych/issues/18");
  await page.goto(`${core.url}/new`);
  await firstWords(page).fill(link);
  await expect(page.getByRole("main").getByText("Откроется здесь, с текстом и обсуждением")).toHaveCount(0);
});
