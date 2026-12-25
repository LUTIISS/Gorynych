import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { isWide } from "../e2e/setup.ts";
import { word } from "../mock/language.ts";
import { type Desk, expect, test } from "./desk.ts";
import { begin, connect, lane, say } from "./steps.ts";

const wide = (page: Page) => isWide(page.viewportSize()?.width);
const line = (page: Page, name: string) => page.getByRole("tree").getByRole("treeitem", { name: new RegExp(name) });

/** The project with a real history. The pretended one has only a folder where that would be. */
function repository(desk: Desk) {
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

async function toFiles(page: Page, desk: Desk) {
  const files = word("Файлы", "Files");
  if (wide(page)) await page.getByRole("radiogroup", { name: word("Что показать", "What to show") }).getByRole("radio", { name: files }).click();
  else {
    await page.goto(`${desk.url}/`);
    await page.getByRole("link", { name: files }).click();
  }
  await expect(page.getByRole("tree")).toBeVisible();
}

test("what an agent changes stands in the tree of the project, with its mark, a moment later", async ({ page, desk }) => {
  repository(desk);
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "правь: src/app.ts");
  await page.getByRole("button", { name: word("Разрешить", "Allow"), exact: true }).click();
  // The pretended one only says so, and the rest is done for it.
  desk.put("Мой проект/src/app.ts", "export const answer = 2;\n");
  desk.put("Мой проект/src/new.ts", "export const next = 2;\n");
  await toFiles(page, desk);
  await line(page, "^src").click();
  await expect(line(page, "^app")).toContainText(word("Изменён", "Changed"));
  await expect(line(page, "^app")).toContainText(word("Последним менял Claude", "Last changed by Claude"));
  await expect(line(page, "^new")).toContainText(word("Новый", "New"));
  await line(page, "^new").click();
  await expect(page.locator("aside, [role=dialog]").getByText("export const next = 2;")).toBeVisible();
});

test("a finished copy goes from the disk with one press, and its branch stays", async ({ page, desk }) => {
  const git = repository(desk);
  const copy = `${desk.project}-trees/one`;
  git("worktree", "add", "-q", "-b", "one", copy);
  desk.put("Мой проект-trees/one/next.md", "# Дальше\n");
  git("-C", copy, "add", "-A");
  git("-C", copy, "commit", "-q", "-m", "Дальше");
  git("merge", "-q", "one");
  await connect(page, desk);
  await begin(page, desk, ["Codex Основная"], "привет");
  await expect(lane(page, "Codex").last()).toBeVisible();
  await page.goto(`${desk.url}/projects`);
  await page.getByRole("main").getByRole("link", { name: /Мой проект/ }).first().click();
  await page.getByRole("link", { name: word("Сколько они занимают и что можно убрать", "How much room they take, and what can go") }).click();
  const free = page.getByRole("region", { name: word("Можно убрать", "Can go") });
  await expect(free).toContainText(word("всё уже в main", "everything is in main"));
  await free.getByRole("button", { name: word("Действия с копией one", "Actions for the copy one") }).click();
  await page.getByRole("menuitem", { name: word("Убрать", "Remove") }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: word("Убрать", "Remove") }).click();
  await expect(free).toHaveCount(0);
  // The page is ahead of the disk.
  await expect.poll(() => existsSync(copy)).toBe(false);
  expect(git("branch", "--list", "one").toString()).toContain("one");
  await expect(page.getByText(word("Ветки без папки: 1", "Branches without a folder: 1"))).toBeVisible();
});

test("a chat takes its memory along to another project", async ({ page, desk }) => {
  test.skip(!wide(page), "the same with fingers");
  desk.put("Другой/план.md", "# План\n");
  await connect(page, desk);
  await begin(page, desk, ["Codex Основная"], "привет");
  await expect(lane(page, "Codex").last()).toBeVisible();
  const other = { data: { path: desk.project.replace("Мой проект", "Другой") }, headers: { "x-gorynych": "1" } };
  expect((await page.request.post(`${desk.url}/api/projects`, other)).ok()).toBe(true);
  const row = page.locator("[data-chat]").first();
  await row.hover();
  await row.getByRole("button").last().click();
  await page.getByRole("menuitem", { name: word("Перенести в проект", "Move to a project") }).click();
  const question = page.getByRole("dialog");
  await question.getByRole("combobox").first().click();
  await page.getByRole("option", { name: "Другой" }).click();
  await question.getByRole("button", { name: word("Перенести", "Move"), exact: true }).click();
  await expect(page.locator("main header").getByRole("link", { name: "Другой" })).toBeVisible();
  await say(page, "среда");
  await expect(lane(page, "Codex").last()).toContainText("/Другой");
  await say(page, "который раз");
  await expect(lane(page, "Codex").last()).toContainText("раз 3");
});

/** Different things in one folder, and none of them is the folder itself. */
function manyThings(desk: Desk) {
  rmSync(join(desk.project, ".git"), { recursive: true });
  for (const name of ["site", "shop"]) {
    desk.put(`Мой проект/github/${name}/src/app.ts`, "export const answer = 1;\n");
    execFileSync("git", ["-C", join(desk.project, "github", name), "init", "-q", "-b", "main"], { stdio: "pipe" });
  }
}

async function edit(page: Page, desk: Desk, way: string) {
  await begin(page, desk, ["Claude Основная"], `правь: ${way}`);
  await page.getByRole("button", { name: word("Разрешить", "Allow"), exact: true }).click();
  await expect(lane(page, "Claude").last()).toBeVisible();
}

test("a chat says which of many things it is about, and one press puts all of them in their places", async ({ page, desk }) => {
  test.skip(!wide(page), "the same with fingers");
  manyThings(desk);
  await connect(page, desk);
  await edit(page, desk, "github/site/src/app.ts");
  await edit(page, desk, "github/shop/src/app.ts");
  await expect(page.getByText(word("Похоже, этот чат о shop", "This chat seems to be about shop"))).toBeVisible();
  await page.getByRole("button", { name: word("Перенести туда", "Move it there") }).click();
  await expect(page.locator("main header").getByRole("link", { name: "shop" })).toBeVisible();
  await say(page, "среда");
  await expect(lane(page, "Claude").last()).toContainText("/github/shop");

  await page.getByRole("link", { name: /^Мой проект/ }).first().hover();
  await page.getByRole("button", { name: word("Действия с проектом Мой проект", "Actions for the project Мой проект") }).click();
  await page.getByRole("menuitem", { name: word("Разложить по проектам", "Sort into projects") }).click();
  const site = page.getByRole("region", { name: "site" });
  await expect(site).toContainText(word("правили 1 файл", "edited 1 file"));
  await page.getByRole("button", { name: word("Перенести 1 чат в 1 проект", "Move 1 chat into 1 project") }).click();
  await expect(page.getByRole("region", { name: word("Переехал 1 чат", "1 chat has moved") })).toContainText("site");
  await page.getByRole("button", { name: word("Вернуть всё", "Take it all back") }).click();
  await expect(page.getByText(word("Всё снова на прежних местах", "Everything is where it was"))).toBeVisible();
  await expect(site).toContainText(word("новый проект", "new project"));
});
