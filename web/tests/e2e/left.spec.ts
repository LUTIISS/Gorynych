import { letIn, test } from "./face-steps.ts";
import { expect, isWide } from "./setup.ts";
import { isApart } from "./steps.ts";

const words = "Работает npm run dev";

test("a server that an agent has left is told of in its chat, leads to it, and ends with a press", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  await expect(page.getByRole("textbox", { name: "Сообщение" })).toBeVisible();
  await expect(page.getByText(words)).toHaveCount(0);
  core.leaveRunning("video", "npm run dev", [5173]);
  const line = page.getByRole("listitem", { name: "Агент запустил это и оставил работать: npm run dev" });
  await expect(line).toContainText(words);
  await expect(line.getByRole("link", { name: "localhost:5173" })).toHaveAttribute("href", "http://localhost:5173");

  await page.goto(`${core.url}/chat/safari`);
  await expect(page.getByRole("textbox", { name: "Сообщение" })).toBeVisible();
  await expect(page.getByText(words)).toHaveCount(0);

  // A page that is opened later knows of it as well.
  await page.goto(`${core.url}/chat/video`);
  await line.getByRole("button", { name: "Остановить npm run dev" }).click();
  await expect(line).toHaveCount(0);
  expect(core.sent("DELETE /api/left/")).toHaveLength(1);
});

test("one that could not be ended is still there, and why is said", async ({ page, core }) => {
  core.leaveRunning("video", "vite");
  await page.goto(`${core.url}/chat/video`);
  const stop = page.getByRole("button", { name: "Остановить vite" });
  await expect(stop).toBeVisible();
  core.state.left[0]!.id = "another";
  await stop.click();
  await expect(page.getByText("Остановить vite не получилось. Эта программа уже закончилась")).toBeVisible();
  await expect(stop).toBeEnabled();
});

test("on a phone the address of a server does not lead to the phone: the Mac hands its site over", async ({ page, context, core, phone }) => {
  core.leaveRunning("video", "npm run dev", [5173]);
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/chat/video`);
  await expect(page.getByRole("button", { name: "localhost:5173" })).toBeVisible();
  await expect(page.getByRole("link", { name: "localhost:5173" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Остановить npm run dev" })).toBeVisible();
});

test("little room on the disk is said once, and a full disk until there is room again", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  core.setRoom({ left: 1_400_000_000, waiting: 0 });
  const little = page.getByText("На диске этого Mac осталось 1,4 ГБ");
  await expect(little).toBeVisible();
  await page.getByRole("status").filter({ has: little }).getByRole("button", { name: "Закрыть" }).click();
  await expect(little).toHaveCount(0);
  await page.goto(`${core.url}/chat/video`);
  core.setRoom({ left: 0, waiting: 2 });
  const full = page.getByRole("alert").filter({ hasText: "2 записи, ждёт в памяти" });
  await expect(full).toBeVisible();
  await expect(full.getByRole("button")).toHaveCount(0);
  core.setRoom();
  await expect(full).toHaveCount(0);
});

test("nothing that is offered covers these words, and whoever stands on the field stays beside them", async ({ page, core }) => {
  core.state.settings = { ...core.state.settings, companion: "gorynych" };
  core.leaveRunning("safari", "npm run dev", [5173]);
  core.setRoom({ left: 0, waiting: 2 });
  await page.goto(`${core.url}/chat/safari`);
  const words = [page.getByRole("alert").filter({ hasText: "ждёт в памяти" }), page.getByRole("listitem", { name: /npm run dev/ })];
  const offers = page.getByRole("group", { name: "Что сказать дальше" });
  await expect(offers).toBeVisible();
  // On a phone there is no room for him.
  const companion = page.locator("[data-companion]");
  if (isWide(page.viewportSize()?.width)) await expect(companion).toBeVisible();
  for (const line of words) {
    expect(await isApart(line, offers)).toBe(true);
    if ((await companion.count()) > 0) expect(await isApart(line, companion)).toBe(true);
  }
});

test("the Mac knows whether anybody can see the page, and asks less while nobody does", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video`);
  await expect.poll(() => core.listeners).toBe(1);
  const [stream] = core.sent("GET /api/stream");
  expect(new URL(stream!.path, core.url).searchParams.get("seen")).toBe("true");
  const turn = (state: "hidden" | "visible") =>
    page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await turn("hidden");
  await expect.poll(() => core.pagesSeen).toEqual([false]);
  await turn("visible");
  await expect.poll(() => core.pagesSeen).toEqual([false, true]);
});

test("whoever does not want an answer to go on by itself says so in the settings", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/chats`);
  const goesOn = page.getByRole("switch", { name: /^Продолжать оборванные ответы/ });
  await expect(goesOn).toBeChecked();
  await goesOn.click();
  await expect(goesOn).not.toBeChecked();
  await expect.poll(() => core.state.settings.goOn).toBe(false);
});
