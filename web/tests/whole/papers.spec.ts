import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Locator, Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { type Desk, expect, test } from "./desk.ts";
import { begin, connect, lane, say } from "./steps.ts";

const fixture = (name: string) => readFileSync(new URL(`../../../crates/draw/fixtures/${name}`, import.meta.url));
const seenIn = (page: Page) => page.locator("aside, [role=dialog]").filter({ has: page.locator("[data-grip]") });
const nameIn = (page: Page, name: string) => lane(page, "Claude").last().getByRole("link", { name });

const isDrawn = (image: Locator) =>
  expect.poll(() => image.evaluate((one: HTMLImageElement) => one.complete && one.naturalWidth > 0)).toBe(true);

/** The colours in the middle of a picture that has been drawn, as they are on the page. */
async function middleOf(image: Locator): Promise<number[]> {
  await isDrawn(image);
  return image.evaluate((one: HTMLImageElement) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: one.naturalWidth, height: one.naturalHeight });
    const pen = canvas.getContext("2d")!;
    pen.drawImage(one, 0, 0);
    return [...pen.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data.slice(0, 3)];
  });
}

async function close(page: Page) {
  await seenIn(page).getByRole("button", { name: word("Закрыть файл", "Close the file") }).click();
  await expect(seenIn(page)).toHaveCount(0);
}

/** What the service says to a page that asks for a file by its path. */
async function ask(page: Page, desk: Desk, what: string, path: string) {
  const chat = new URL(page.url()).pathname.split("/").at(-1);
  return page.request.get(`${desk.url}/api/chats/${chat}/papers/${what}?${new URLSearchParams({ path })}`);
}

test("a file that an agent has named is seen as it lies on the Mac, and anew when it has changed", async ({ page, desk }) => {
  test.skip(process.platform !== "darwin", "macOS draws the pages");
  const deck = desk.put("Рабочий стол/Отчёт за неделю.pdf", fixture("deck.pdf"));
  const photo = desk.put("Рабочий стол/фото.heic", fixture("picture.heic"));
  const locked = desk.put("Рабочий стол/договор.pdf", fixture("locked.pdf"));
  desk.put("Мой проект/src/app.ts", "// Ответ\nexport const answer = 42;\n");
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], `Готово: \`${deck}\`, снимок ${photo}, ${locked} и src/app.ts:2`);

  await nameIn(page, "Отчёт за неделю.pdf").click();
  const seen = seenIn(page);
  await expect(seen.getByRole("status").filter({ hasText: "Страница 1 из 3" })).toBeAttached();
  await isDrawn(seen.getByRole("img", { name: "Страница 1 из 3" }));
  // An agent writes it anew with another program: it is another file at the same place.
  desk.put("Рабочий стол/Отчёт за неделю.pdf", fixture("locked.pdf"));
  await expect(seen.getByRole("heading", { name: "Нужен пароль" })).toBeVisible();
  desk.put("Рабочий стол/Отчёт за неделю.pdf", fixture("deck.pdf"));
  await expect(seen.getByRole("img", { name: "Страница 1 из 3" })).toBeVisible();
  await expect(seen.getByText("Обновился только что")).toBeVisible();
  await close(page);

  await nameIn(page, "фото.heic").click();
  expect(await middleOf(seen.getByRole("img", { name: "фото.heic" }))).not.toEqual([0, 0, 0]);
  await close(page);
  await nameIn(page, "договор.pdf").click();
  await expect(seen.getByRole("heading", { name: "Нужен пароль" })).toBeVisible();
  await close(page);
  await nameIn(page, "app.ts:2").click();
  await expect(seen.locator('[data-line="2"]')).toHaveText("2export const answer = 42;");
});

test("what nobody has named stays closed, and so does whatever holds a key", async ({ page, desk }) => {
  const named = desk.put("Рабочий стол/план.md", "# План\n");
  const beside = desk.put("Рабочий стол/письмо.md", "Личное\n");
  const key = desk.put(".ssh/id_ed25519", "-----BEGIN OPENSSH PRIVATE KEY-----\n");
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], `План: ${named}, вход: ${key}`);
  await expect(nameIn(page, "план.md")).toBeVisible();
  await expect(lane(page, "Claude").getByRole("link", { name: "id_ed25519" })).toHaveCount(0);
  expect((await ask(page, desk, "text", named)).ok()).toBe(true);
  for (const what of ["look", "text", "file", "page"]) {
    // Of one that is there and of one that is not the same is said.
    for (const path of [beside, `${beside}.нет`]) {
      const answer = await ask(page, desk, what, path);
      expect([answer.status(), (await answer.json()).code], `${what} ${path}`).toEqual([422, "not_named"]);
    }
    const answer = await ask(page, desk, what, key);
    expect((await answer.json()).code, what).toBe("secret");
  }
  // Said in another chat, it is said there and not here.
  await say(page, `ещё ${beside}`);
  await expect(nameIn(page, "письмо.md")).toBeVisible();
  await begin(page, desk, ["Claude Основная"], "привет");
  await expect(lane(page, "Claude")).toContainText("Ты сказал: привет");
  expect((await (await ask(page, desk, "text", beside)).json()).code).toBe("not_named");
});

test("nothing in a file runs, and nothing of it reaches the net", async ({ page, desk }) => {
  const heard: string[] = [];
  const listener = createServer((request, answer) => {
    heard.push(request.url ?? "");
    answer.end();
  });
  await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const net = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
  const evil = `document.title = "взломано"; fetch("${net}/script");`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="80" height="60">
    <style>@import url(${net}/import); rect { fill: url(${net}/fill) red }</style>
    <rect width="80" height="60" fill="green"/><image xlink:href="${net}/image" width="9" height="9"/>
    <foreignObject width="9" height="9"><iframe xmlns="http://www.w3.org/1999/xhtml" src="${net}/frame"/></foreignObject>
    <script>${evil}</script></svg>`;
  const picture = desk.put("Мой проект/знак.svg", svg);
  const html = desk.put("Мой проект/страница.html", `<img src="${net}/picture"><script>${evil}</script><h1>Привет</h1>`);
  const text = desk.put("Мой проект/план.md", `# План\n\n![вид](${net}/view)\n\n<script>${evil}</script>\n`);
  try {
    await connect(page, desk);
    await begin(page, desk, ["Claude Основная"], `Три: ${picture}, ${html} и ${text}`);
    await nameIn(page, "знак.svg").click();
    await isDrawn(seenIn(page).getByRole("img", { name: "знак.svg" }));
    await close(page);
    await nameIn(page, "страница.html").click();
    const frame = seenIn(page).locator("iframe").contentFrame();
    await expect(frame.getByRole("heading", { name: "Привет" })).toBeVisible();
    await close(page);
    await nameIn(page, "план.md").click();
    await expect(seenIn(page).getByRole("heading", { name: "План", exact: true })).toBeVisible();
    // As a page of its own as well, for whoever is given its address.
    const chat = new URL(page.url()).pathname.split("/").at(-1);
    for (const [what, path] of [["file", picture], ["file", html], ["locked", html]] as const) {
      const address = `${desk.url}/api/chats/${chat}/papers/${what}?${new URLSearchParams({ path })}`;
      // What a browser does not show it saves, and then there is no page at all.
      await page.goto(address).catch(() => undefined);
      await page.waitForTimeout(300);
      expect(await page.title()).not.toContain("взломано");
    }
    expect(heard).toEqual([]);
  } finally {
    listener.close();
  }
});

test("a deck of PowerPoint, a table of Excel and a page of the web are seen without the programs that have made them", async ({ page, desk }) => {
  test.skip(process.platform !== "darwin", "macOS lays them out");
  const deck = desk.put("Рабочий стол/Обзор недели.pptx", fixture("deck.pptx"));
  const table = desk.put("Рабочий стол/Смета.xlsx", fixture("table.xlsx"));
  desk.put("Мой проект/сайт/index.html", '<link rel="stylesheet" href="style.css"><h1>Привет</h1>');
  desk.put("Мой проект/сайт/style.css", "h1 { color: rgb(1, 2, 3) }");
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], `Готово: ${deck}, ${table} и папка сайт/`);

  await nameIn(page, "Обзор недели.pptx").click();
  const seen = seenIn(page);
  await expect(seen.getByRole("status").filter({ hasText: "Страница 1 из 3" })).toBeAttached();
  await isDrawn(seen.getByRole("img", { name: "Страница 1 из 3" }));
  await expect(seen).toContainText("Нарисовано без PowerPoint.");
  await close(page);

  await nameIn(page, "Смета.xlsx").click();
  await expect(seen.getByRole("cell", { name: "25,6%" })).toBeVisible();
  await expect(seen.getByRole("cell", { name: "Статья" })).toHaveCSS("background-color", "rgb(31, 56, 100)");
  await seen.getByRole("button", { name: "Люди" }).click();
  await expect(seen.getByRole("cell", { name: "Антон" })).toBeVisible();
  await close(page);

  await nameIn(page, "сайт").click();
  await seen.getByRole("button", { name: "index.html" }).click();
  await expect(seen.locator("iframe").contentFrame().getByRole("heading", { name: "Привет" })).toHaveCSS("color", "rgb(1, 2, 3)");
});

test("the head of a chat has everything that was made or given there", async ({ page, desk }) => {
  const brief = desk.put("Рабочий стол/бриф.md", "# Бриф\n");
  desk.put("Рабочий стол/чужое.md", "Личное\n");
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], `Бриф: ${brief}`);
  await expect(nameIn(page, "бриф.md")).toBeVisible();
  await page.getByRole("button", { name: "Файлы чата" }).click();
  const list = page.getByRole("dialog", { name: "Файлы чата" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("listitem")).toContainText("бриф.md");
  await list.getByRole("button", { name: /бриф\.md/ }).click();
  await expect(seenIn(page).getByRole("heading", { name: "Бриф", exact: true })).toBeVisible();
});
