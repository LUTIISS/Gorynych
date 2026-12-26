import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { openFolder, takeButton } from "../e2e/folder-steps.ts";
import { word } from "../mock/language.ts";
import { type Desk, expect } from "./desk.ts";

export const lane = (page: Page, name: string) => page.getByRole("article", { name: word(`Ответ: ${name}`, `Answer: ${name}`), exact: true });

export async function say(page: Page, words: string) {
  await page.getByRole("textbox", { name: word("Сообщение", "Message") }).fill(words);
  await page.getByRole("button", { name: word("Отправить", "Send"), exact: true }).click();
}

export async function connect(page: Page, desk: Desk) {
  await page.goto(desk.link());
  await page.getByRole("button", { name: word("Подключить", "Connect") }).click();
  await expect(page).toHaveURL(`${desk.url}/`);
  // Without this new chats decide by themselves from the beginning.
  const settings = { data: { mode: "ask" }, headers: { "x-gorynych": "1" } };
  expect((await page.request.patch(`${desk.url}/api/settings`, settings)).ok()).toBe(true);
}

/** Begins a chat in the only project there is, and adds that project first if need be. `checks`: who looks at the work. */
export async function begin(page: Page, desk: Desk, members: string[], words: string, checks?: string) {
  await page.goto(`${desk.url}/new`);
  const choice = page.getByRole("checkbox");
  await expect(choice.first()).toBeVisible();
  const add = page.getByRole("button", { name: word("Добавить проект", "Add a project") });
  if (await page.getByText(word("Чат живёт в папке проекта", "A chat lives in a project folder")).isVisible()) {
    await add.click();
    await openFolder(page, "Мой проект");
    await takeButton(page).click();
  }
  await expect(page.getByRole("combobox", { name: word("Проект", "Project") })).toHaveText("Мой проект");
  for (const box of await choice.all()) await box.uncheck();
  for (const name of members) await page.getByRole("checkbox", { name }).check();
  if (checks) {
    await page.getByRole("button", { name: `Настроить: ${checks}` }).click();
    await page.getByRole("combobox", { name: `Роль: ${checks}` }).click();
    await page.getByRole("option", { name: "Проверяющий" }).click();
    await page.getByRole("switch", { name: "Проверять остальных" }).click();
  }
  await page.getByRole("textbox", { name: word("С чего начать", "What to start with") }).fill(words);
  await page.getByRole("button", { name: word("Начать чат", "Start") }).click();
  await expect(page).toHaveURL(/\/chat\//);
}

/** Opens the way on the Mac, as the person does it, up to the code for the camera. Gives what the code says. */
export async function linkForPhone(page: Page, desk: Desk): Promise<string> {
  await page.goto(desk.link());
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page).toHaveURL(`${desk.url}/`);
  await page.goto(`${desk.url}/settings/devices`);
  const way = page.getByRole("region", { name: /Доступ снаружи/ });
  await way.getByRole("button", { name: "Включить" }).click();
  await way.getByRole("button", { name: "Подключить iPhone" }).click();
  await page.getByRole("button", { name: "Понимаю, подключить" }).click();
  const code = page.getByRole("dialog").getByText(/^https:\/\/\S+#/);
  await expect(page.getByRole("img", { name: /QR-код/ })).toBeVisible();
  return code.innerText();
}

/** The project with a real history. The pretended one has only a folder where that would be. */
export function repository(desk: Desk) {
  const git = (...words: string[]) =>
    execFileSync("git", ["-C", desk.project, "-c", "user.name=Тест", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null", ...words], { stdio: "pipe" });
  rmSync(join(desk.project, ".git"), { recursive: true });
  desk.put("Мой проект/src/app.ts", "export const answer = 1;\n");
  desk.put("Мой проект/.gitignore", "node_modules/\n");
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "Первый шаг");
  return git;
}
