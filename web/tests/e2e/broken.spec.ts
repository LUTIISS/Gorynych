import type { Page } from "@playwright/test";
import type { EventBody } from "../../src/api/types.ts";
import { expect, isWide, test } from "./setup.ts";
import { lanes, messageBox, send, thread } from "./steps.ts";

/** What no Mac has ever sent, and what breaks a page is always something of that kind. */
const odd = (body: object) => body as unknown as EventBody;

/** The console says it as well, each browser in its own way, and says nothing else. */
function expected(complaints: string[], what: RegExp) {
  expect(complaints.filter((said) => !what.test(said))).toEqual([]);
  complaints.length = 0;
}

const plain = (page: Page) => page.getByRole("alert").filter({ hasText: "Чат показан простым текстом" });

test("an answer that cannot be drawn is there as plain text, and the rest of the chat is as it was", async ({ page, core, complaints }) => {
  await page.goto(`${core.url}/chat/safari`);
  const lane = lanes(page, "Claude").last();
  await expect(lane).toBeVisible();
  const before = await thread(page).getByRole("article").count();
  core.store("safari", odd({ kind: "note", text: { nobody: "has expected this" } }), core.chat("safari").members[0]!.id);
  const piece = thread(page).getByText('{"nobody":"has expected this"}');
  await expect(piece).toBeVisible();
  await expect(thread(page).getByText("Этот кусок не получилось нарисовать")).toHaveCount(1);
  expect(await thread(page).getByRole("article").count()).toBeGreaterThanOrEqual(before);
  // What only stands beside the work is missing then, without a word.
  core.store("safari", odd({ kind: "answer", text: { nobody: "either" } }), core.chat("safari").members[0]!.id);
  const places = () => core.sent("POST /api/trouble").map(({ body }) => (body as { where: string }).where);
  await expect.poll(places).toContain("acts");
  await expect(page.getByText("Страница сломалась")).toHaveCount(0);
  await expect(plain(page)).toHaveCount(0);
  // Whoever repairs it can read where it was.
  expect(places()).toContain("note");
  await send(page, "Пишем дальше");
  await expect(page.getByRole("article", { name: "Твоё сообщение" }).last()).toContainText("Пишем дальше");
  expected(complaints, /React error #31|is not a function|Unexpected value/);
});

test("a chat that cannot be drawn at all is read as plain text, and goes on", async ({ page, core, complaints }) => {
  core.store("order", odd({ kind: "user", text: "Это сломает страницу" }));
  await page.goto(`${core.url}/chat/order`);
  await expect(plain(page)).toBeVisible();
  await expect(page.getByText("Это сломает страницу")).toBeVisible();
  // Somebody still waits for a yes, and gets it here.
  await expect(page.getByRole("button", { name: "Разрешить", exact: true })).toBeVisible();
  // At its end, as every chat.
  await expect(plain(page)).toBeInViewport();
  await send(page, "Мы ещё здесь?");
  await expect(page.getByText("Мы ещё здесь?")).toBeVisible();
  core.actor("order").say("Да, и всё цело.");
  await expect(page.getByText("Да, и всё цело.")).toBeVisible();
  const [told] = core.sent("POST /api/trouble").map(({ body }) => body as { where: string; what: string; trace: string });
  expect(told).toMatchObject({ where: "thread", what: expect.stringContaining("TypeError"), chat: "order" });
  expect(told!.trace).not.toContain(core.url);
  expect(JSON.stringify(told)).not.toContain("Это сломает");
  await expect(page.getByRole("button", { name: "Скопировать подробности" })).toBeVisible();
  // It is still in the chat, so the usual view breaks again, and nobody is left with an empty page.
  await page.getByRole("button", { name: "Открыть как обычно" }).click();
  await expect(plain(page)).toBeVisible();
  expected(complaints, /TypeError/);
});

test("an address with a question mark in the last answer does not close the chat", async ({ page, core }) => {
  core.actor("safari").say("Готово.\nhttp://localhost:5290/?tab=2");
  await page.goto(`${core.url}/chat/safari`);
  await expect(thread(page).getByText("http://localhost:5290/?tab=2")).toBeVisible();
  await expect(messageBox(page)).toBeVisible();
  expect(core.sent("POST /api/trouble")).toEqual([]);
});

test("what somebody else has changed in the page is drawn anew by itself", async ({ page, core, complaints }) => {
  await page.goto(`${core.url}/chat/video`);
  const lane = lanes(page, "Claude").last();
  await expect(lane).toBeVisible();
  core.actor("video").write("Смотрю дальше");
  await expect(lane).toContainText("Смотрю дальше");
  // As a translation does it: the words lie in another element now, and React does not find its own.
  await lane.evaluate((article) => {
    for (const p of article.querySelectorAll("p")) {
      const other = document.createElement("font");
      other.append(...p.childNodes);
      p.replaceWith(other);
    }
  });
  const claude = core.actor("video");
  claude.endBlock();
  claude.finish();
  await expect(lane).toContainText("Смотрю дальше");
  await expect(page.getByText("Этот кусок не получилось нарисовать")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(core.sent("POST /api/trouble"), "it is whole again, and nobody has to repair anything").toEqual([]);
  expected(complaints, /not a child of this node|can not be found here/);
});

test("a page of the settings that breaks takes neither the list with it nor the other pages", async ({ page, core, complaints, viewport }) => {
  core.state.roles = [{ id: "odd", name: "Странная", words: { nobody: "has expected this" } as unknown as string }];
  await page.goto(`${core.url}/settings/roles`);
  await expect(page.getByRole("alert")).toContainText("Страница сломалась");
  expect(core.sent("POST /api/trouble").map(({ body }) => (body as { where: string }).where)).toContain("settings-roles");
  // On a phone the list is a step away, and beside the page it has stayed.
  if (!isWide(viewport?.width)) await page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "Настройки" }).click();
  await page.getByRole("main").getByRole("link", { name: /^Чаты/ }).click();
  await expect(page.getByRole("radio", { name: "Решает сам" })).toBeChecked();
  expected(complaints, /is not a function|is not a string|undefined/);
});

test("a page that is broken as a whole leads to the plain one, which the service writes itself", async ({ page, core, complaints }) => {
  const device = { id: "x", name: { nobody: "has expected this" }, createdAt: new Date().toISOString(), seenAt: new Date().toISOString(), current: false };
  await page.route("**/api/devices", (route) => route.fulfill({ json: [device] }));
  await page.goto(`${core.url}/devices`);
  const broken = page.getByRole("alert").filter({ hasText: "Страница сломалась" });
  await expect(broken.getByRole("link", { name: "Что сломалось" })).toHaveAttribute("href", "/state");
  expected(complaints, /React error #31/);
});
