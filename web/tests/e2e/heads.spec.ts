import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { chatAddress } from "../../src/lib/windows.ts";
import { expect, isWide, test } from "./setup.ts";
import { boxOf } from "./steps.ts";

/** What the app asks the page when somebody presses in the upper part of its window. */
const ask = await readFile(new URL("../../../apps/mac/src/grip.js", import.meta.url), "utf8");
const isFree = (page: Page, x: number, y: number) => page.evaluate<boolean>(`${ask.trim()}(${x}, ${y})`);
async function isFreeAt(page: Page, place: Locator) {
  const box = await boxOf(place);
  return isFree(page, box.x + box.width / 2, box.y + box.height / 2);
}

test("a window of the app is moved by its head and by its upper edge, and by nothing that can be pressed or read", async ({
  page,
  core,
  viewport,
}) => {
  test.skip(!isWide(viewport?.width), "the windows of the app are wide");
  core.app = { atLogin: false, notices: true };
  await page.goto(core.url + chatAddress("safari"));
  const main = page.getByRole("main");
  const title = main.getByRole("heading", { level: 1 });
  await expect(title).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-app");
  const width = viewport!.width;

  // The strip beside the three buttons of macOS, over the sidebar and over the chat.
  for (const x of [120, width / 2, width - 40]) expect(await isFree(page, x, 12), `the edge at ${x}`).toBe(true);
  expect(await isFreeAt(page, title), "the title").toBe(true);
  const head = await boxOf(main.locator("[data-head]"));
  expect(await isFree(page, head.x + head.width / 2, head.y + head.height - 12), "between the title and the buttons").toBe(true);
  for (const button of await main.locator("[data-head]").getByRole("button").all()) expect(await isFreeAt(page, button)).toBe(false);
  expect(await isFreeAt(page, page.getByRole("button", { name: "Свернуть панель" })), "in the sidebar").toBe(false);
  expect(await isFreeAt(page, main.getByRole("article").first()), "a message").toBe(false);
  expect(await isFreeAt(page, page.getByRole("textbox", { name: "Сообщение" })), "the field").toBe(false);
  // Nothing is marked by a hand that only wants to move the window.
  await expect(title).toHaveCSS("-webkit-user-select", "none");

  // Under a dialog only the edge is left.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await isFree(page, width / 2, 12)).toBe(true);
  expect(await isFree(page, head.x + head.width / 2, head.y + head.height - 12)).toBe(false);
});

test("a chat with a schedule has a clock beside its title, and its head is as high as that of any other", async ({ page, core }) => {
  core.state.repeats.push({
    id: "repeat",
    chatId: "video",
    text: "Прогони тесты",
    to: [core.chat("video").members[0]!.id],
    rule: { kind: "every", minutes: 180 },
    on: true,
    next: new Date(Date.now() + 180 * 60_000).toISOString(),
  });
  const heights: number[] = [];
  for (const id of ["safari", "video"]) {
    await page.goto(core.url + chatAddress(id));
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(core.chat(id).title);
    heights.push((await boxOf(page.getByRole("main").locator("[data-head]"))).height);
  }
  await expect(page.getByRole("button", { name: /^Повторяется: / })).toBeVisible();
  expect(heights[1]).toBe(heights[0]);
});
