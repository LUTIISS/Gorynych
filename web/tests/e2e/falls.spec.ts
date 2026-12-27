import type { Page } from "@playwright/test";
import { expect, test } from "./setup.ts";
import { word } from "../mock/language.ts";

// The app itself has fallen and is open again: a line over every page, and a window that says why in plain words and has all for whoever repairs it.

const line = (page: Page) => page.getByRole("status").filter({ hasText: word("Горыныч упал", "Gorynych has crashed") });
const inside = (page: Page) => page.getByRole("dialog", { name: word("Горыныч упал", "Gorynych has crashed") });

/** What is copied is caught where it goes to the clipboard, which not every browser lets a test read. */
const catchCopies = (page: Page) =>
  page.evaluate(() => {
    const keep = (words: string) => ((window as any).copied = words);
    const write = async ([item]: any[]) => keep(await (await item.getType("text/plain")).text());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (words: string) => void keep(words), write } });
  });
const copied = (page: Page) => page.evaluate(() => (window as any).copied as string | undefined);

test("after a fall every page says so, and the window tells why, at what and that nothing is lost", async ({ page, core }) => {
  await page.goto(`${core.url}/board`);
  await expect(line(page)).toHaveCount(0);
  core.falls.falls();
  await expect(line(page)).toBeVisible();
  await line(page).getByRole("button", { name: word("Что случилось", "What happened") }).click();
  await expect(inside(page)).toContainText(word("ходил по кругу", "went in circles"));
  await expect(inside(page).getByRole("region", { name: word("Команда", "Command") })).toHaveText("${DOCKER:-docker compose} up -d");
  await expect(inside(page)).toContainText(word("Чаты, файлы и входы на месте", "Chats, files and sign-ins are all there"));
  // Whoever has opened it knows of it.
  await expect.poll(() => core.state.fall).toBeUndefined();
  await page.keyboard.press("Escape");
  await expect(inside(page)).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
});

test("the report is copied with one press, with the command only while the person wants that", async ({ page, core }) => {
  core.falls.falls();
  await page.goto(`${core.url}/board`);
  await catchCopies(page);
  await line(page).getByRole("button", { name: word("Что случилось", "What happened") }).click();
  const copy = inside(page).getByRole("button", { name: word("Скопировать отчёт", "Copy the report") });
  await copy.click();
  await expect.poll(() => copied(page)).toContain("look_through");
  expect(await copied(page)).toContain("${DOCKER:-docker compose} up -d");
  await inside(page).getByRole("checkbox", { name: word("Вместе с командой, на которой он упал", "With the command at which it crashed") }).click();
  await inside(page).getByRole("button", { name: word("Скопировано", "Copied") }).click();
  await expect.poll(() => copied(page)).toContain("a command of 31 letters");
  expect(await copied(page)).not.toContain("DOCKER");
});

test("a stranger gets the names of the functions in an issue, and never the command", async ({ page, core }) => {
  core.falls.falls();
  await page.goto(`${core.url}/board`);
  await line(page).getByRole("button", { name: word("Что случилось", "What happened") }).click();
  const issue = await inside(page).getByRole("link", { name: word("Сообщить на GitHub", "Report on GitHub") }).getAttribute("href");
  const address = new URL(issue!);
  expect(address.origin + address.pathname).toBe("https://github.com/LUTIISS/Gorynych/issues/new");
  expect(address.searchParams.get("title")).toBe("0.16.0 fell: it went round in circles");
  expect(address.searchParams.get("body")).toContain("look_through");
  expect(issue).not.toContain("DOCKER");
});

test("a model explains it only when somebody presses, and a no is said in words", async ({ page, core }) => {
  const { at } = core.falls.falls();
  await page.goto(`${core.url}/board?open=fall&for=${encodeURIComponent(at)}`);
  const explain = inside(page).getByRole("button", { name: word("Объяснить простыми словами", "Explain in plain words") });
  await expect(explain).toBeVisible();
  expect(core.sent("/falls/explain")).toEqual([]);
  core.failures.push({ request: "POST /api/falls/explain", how: "refuse", problem: "Лимит кончился." });
  await explain.click();
  await expect(inside(page).getByText("Лимит кончился.")).toBeVisible();
  await explain.click();
  await expect(inside(page).getByRole("region", { name: word("Объяснение", "Explanation") })).toContainText(word("застрял на ней", "got stuck on it"));
  await expect(explain).toHaveCount(0);
  expect(core.sent("/falls/explain").at(-1)?.body).toEqual({ at });
});

test("whoever does not want to know puts the line away, and finds the fall in the settings", async ({ page, core }) => {
  core.falls.falls({ times: 3 });
  const { at } = core.falls.falls({ kind: "mistake", hand: undefined, times: 4 });
  core.itself.troubles = [{ at, times: 4 }];
  await page.goto(`${core.url}/board`);
  await expect(line(page)).toContainText(word("4-й раз за час", "4 times within an hour"));
  await line(page).getByRole("button", { name: word("Убрать", "Dismiss") }).click();
  await expect(line(page)).toHaveCount(0);
  await page.goto(`${core.url}/settings/state`);
  await page.getByRole("button", { name: word("Что случилось", "What happened") }).click();
  await expect(inside(page)).toContainText(word("нашлась ошибка", "There is a mistake in it"));
  await expect(inside(page).getByRole("checkbox")).toHaveCount(0);
});
