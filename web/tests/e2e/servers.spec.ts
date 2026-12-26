import type { Page } from "@playwright/test";
import { face, openOverview, overview } from "./overview-steps.ts";
import { expect, isWide, test } from "./setup.ts";
import { commandKey, messageBox } from "./steps.ts";

const HOME = "gorynych";
const part = (page: Page, name: string | RegExp) => overview(page).getByRole("region", { name });
const row = (page: Page, of: string | RegExp, name: string) => part(page, of).getByRole("listitem", { name, exact: true });
/** What is done less often stands in its menu. */
async function choose(page: Page, of: string, name: string, what: string) {
  await row(page, of, name).getByRole("button", { name: `Что сделать с ${name}` }).click();
  await page.getByRole("menuitem", { name: what }).click();
}

test("everything that runs for a project stands beside the chat, with what it holds", async ({ page, core }) => {
  core.setMember(core.actor("safari").id, { state: "working" });
  core.servers.run(HOME, "npm run dev", { ports: [5173], chatId: "safari" });
  core.servers.run(HOME, "http.server 8000", { ports: [8000], memory: 20, folder: "docs/site" });
  core.servers.run(HOME, "next dev", { chatId: "order", memory: 10 });
  core.servers.compose(HOME, "shop", [
    { name: "db", image: "postgres:16", ports: [5432], memory: 200 * 1024 * 1024, processor: 2 },
    { name: "cache", runs: false },
  ]);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Серверы");
  // Claude with 380 MB and the server of this chat with 142.
  await expect(part(page, "Память")).toContainText("Этот чат держит547 МБ");
  await expect(part(page, "Память")).toContainText("Весь проект: 1,2 ГБ, из них контейнеры 210 МБ");
  const own = row(page, "Работает", "npm run dev");
  await expect(own).toContainText("149 МБ");
  await expect(own.getByRole("link", { name: "localhost:5173" })).toHaveAttribute("href", "http://localhost:5173");
  await expect(own).toContainText("Из этого чата");
  await expect(row(page, "Работает", "http.server 8000")).toContainText("Из терминалав папке docs/site");
  await expect(row(page, "Работает", "next dev").getByRole("link", { name: /^Порядок лимитов/ })).toHaveAttribute("href", "/chat/order");

  // A container is stopped by its name, and Docker is told of nothing else.
  await expect(row(page, "Контейнеры: shop", "db")).toContainText("localhost:5432");
  await row(page, "Контейнеры: shop", "db").getByRole("button", { name: "Остановить db" }).click();
  await expect(row(page, "Контейнеры: shop", "db")).toContainText("Остановлен");
  expect(core.sent("/containers").filter(({ method }) => method === "POST").map(({ body }) => body)).toEqual([{ ids: ["shop-db"], on: false, again: false }]);
  await part(page, "Контейнеры: shop").getByRole("button", { name: /^Запустить все/ }).click();
  await expect(row(page, "Контейнеры: shop", "cache").getByRole("button", { name: "Остановить cache" })).toBeVisible();
  await choose(page, "Контейнеры: shop", "cache", "Запустить заново");
  await expect.poll(() => core.sent("/containers").findLast(({ method }) => method === "POST")?.body).toEqual({ ids: ["shop-cache"], on: true, again: true });
  core.servers.said["shop-cache"] = "Ready to accept connections";
  await choose(page, "Контейнеры: shop", "cache", "Что он пишет");
  await expect(page.getByRole("dialog", { name: "Что пишет cache" })).toContainText("Ready to accept connections");
});

test("a server is stopped and started again, and the first time the whole command is shown", async ({ page, core }) => {
  core.servers.run(HOME, "npm run dev", { ports: [5173], chatId: "safari" });
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Серверы");
  await row(page, "Работает", "npm run dev").getByRole("button", { name: "Остановить npm run dev" }).click();
  const rests = row(page, "Можно запустить снова", "npm run dev");
  await expect(rests).toBeVisible();
  await rests.getByRole("button", { name: "Запустить npm run dev" }).click();
  const question = page.getByRole("alertdialog", { name: "Запустить npm run dev на этом Mac?" });
  await expect(question).toContainText("node /opt/homebrew/bin/npm run dev");
  await expect(question).toContainText("В папке ~/Projects/gorynych");
  await question.getByRole("button", { name: "Отмена" }).click();
  await expect(rests).toBeVisible();
  await rests.getByRole("button", { name: "Запустить npm run dev" }).click();
  await question.getByRole("button", { name: "Запустить", exact: true }).click();
  const runs = row(page, "Работает", "npm run dev");
  await expect(runs).toBeVisible();
  // From then on nobody asks.
  await choose(page, "Работает", "npm run dev", "Запустить заново");
  await expect(question).toHaveCount(0);
  await expect.poll(() => core.sent("/servers/").filter(({ method }) => method === "POST").map(({ body }) => body)).toEqual([
    { agreed: true },
    { agreed: false, again: true },
  ]);

  // What it says can be read, and goes on.
  const [server] = core.servers.here(HOME).runs;
  core.servers.said[server!.kept!] = "ready at 5173";
  await choose(page, "Работает", "npm run dev", "Что он пишет");
  const log = page.getByRole("dialog", { name: "Что пишет npm run dev" });
  await expect(log).toContainText("ready at 5173");
  core.servers.said[server!.kept!] = "ready at 5173\npage reload src/app.tsx";
  await expect(log).toContainText("page reload");
});

test("all of them are stopped with one press, and stay in the list to be started again", async ({ page, core }) => {
  for (const name of ["npm run dev", "next dev", "http.server 8000"]) core.servers.run(HOME, name);
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Серверы");
  await part(page, "Работает").getByRole("button", { name: "Остановить все" }).click();
  await expect(part(page, "Можно запустить снова").getByRole("listitem")).toHaveCount(3);
  await expect(part(page, "Работает")).toHaveCount(0);
});

test("what a server has against its start stands under it, and it can be taken off the list", async ({ page, core }) => {
  core.servers.rest(HOME, "npm run dev", { isKnown: true });
  core.servers.against = "Error: listen EADDRINUSE: address already in use :::3000";
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Серверы");
  const rests = row(page, "Можно запустить снова", "npm run dev");
  await rests.getByRole("button", { name: "Запустить npm run dev" }).click();
  await expect(rests.getByRole("alert")).toContainText("address already in use :::3000");
  await choose(page, "Можно запустить снова", "npm run dev", "Убрать из списка");
  await expect(rests).toHaveCount(0);
  await expect(part(page, "Работает")).toContainText("Здесь пока ничего не работает");
});

test("a Docker that does not run is named only where the project expects one", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await openOverview(page, "Серверы");
  await expect(part(page, "Память")).toContainText("Этот чат сейчас не занимает память");
  await expect.poll(() => core.sent("GET /api/projects/gorynych/containers").length).toBeGreaterThan(0);
  await expect(part(page, /Контейнеры/)).toHaveCount(0);
  core.servers.containers[HOME] = { docker: "off", hasCompose: true, all: [] };
  await page.reload();
  if (!isWide(page.viewportSize()?.width)) await expect(face(page, "Серверы")).toBeChecked();
  await expect(part(page, "Контейнеры")).toContainText("Docker не запущен");
});

test("the strip over the field leads to all servers", async ({ page, core }) => {
  core.leaveRunning("safari", "npm run dev", [5173]);
  core.servers.run(HOME, "npm run dev", { ports: [5173], chatId: "safari" });
  await page.goto(`${core.url}/chat/safari`);
  await page.getByRole("button", { name: "Работает npm run dev" }).click();
  await expect(face(page, "Серверы")).toBeChecked();
  await expect(row(page, "Работает", "npm run dev")).toBeVisible();
});

test("the search finds them, by their name", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/safari`);
  await messageBox(page).waitFor();
  await page.keyboard.press(`${await commandKey(page)}+k`);
  await page.keyboard.type("сервер");
  await page.getByRole("option", { name: "Все серверы проекта" }).click();
  await expect(face(page, "Серверы")).toBeChecked();
});
