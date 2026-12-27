import type { Page } from "@playwright/test";
import { expect, ROUNDS, test } from "./setup.ts";
import { lanes, leftBelow, messageBox, messages, thread } from "./steps.ts";

const chip = (page: Page, name: string) => page.getByRole("group", { name: "Кто ответит" }).getByRole("button", { name, exact: true });
const placeOf = (page: Page) => thread(page).evaluate((view) => view.scrollTop);
const isAt = (page: Page, place: number) =>
  expect.poll(async () => Math.abs((await placeOf(page)) - place), `the chat stands at ${place}`).toBeLessThanOrEqual(1);

test("whoever presses a name beside the field goes on typing, and the words are all there", async ({ page, long, isMobile }) => {
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  await messageBox(page).click();
  // These a test really presses, one by one. Others come as whole words, and past every key.
  await page.keyboard.type("Ok");
  await chip(page, "Codex").click();
  await page.keyboard.type(" go");
  await expect(messageBox(page)).toHaveValue("Ok go");
  await expect(messageBox(page)).toBeFocused();

  // The same with a press on an answer, and what was written goes with Enter from there.
  await lanes(page, "Claude").last().getByText(`Ответ ${ROUNDS}.`).click();
  await page.keyboard.type("!");
  await expect(messageBox(page)).toHaveValue("Ok go!");
  if (isMobile) return;
  await chip(page, "Codex").click();
  await page.keyboard.press("Enter");
  await expect(messages(page).last()).toContainText("Ok go!");
  expect(long.sent("/messages").at(-1)!.body.to).toHaveLength(2);
});

test("a shortcut and an open menu keep their keys", async ({ page, long }) => {
  await page.goto(`${long.url}/chat/long`);
  await lanes(page, "Claude").last().getByRole("button", { name: "Действия с ответом: Claude" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("z");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(messageBox(page)).toHaveValue("");
  // Beside the edge that a mouse pulls the list by.
  await thread(page).click({ position: { x: 24, y: 4 } });
  await page.keyboard.press("Enter");
  await page.keyboard.press("Backspace");
  await expect(messageBox(page)).toHaveValue("");
  await expect(messageBox(page)).not.toBeFocused();
});

test("the keys for a page turn the chat from the field, and the last one leads back to its end", async ({ page, long }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${long.url}/chat/long`);
  await expect(page.getByText(`Ответ ${ROUNDS}.`)).toBeInViewport();
  await messageBox(page).click();
  const [end, one] = [await placeOf(page), await thread(page).evaluate((view) => view.clientHeight - 96)];
  await page.keyboard.press("PageUp");
  await isAt(page, end - one);
  await page.keyboard.press("PageUp");
  await isAt(page, end - 2 * one);
  await page.keyboard.press("PageDown");
  await isAt(page, end - one);
  await page.keyboard.press("End");
  await expect.poll(() => leftBelow(page)).toBeLessThanOrEqual(1);

  // Among words they turn it as well, and whoever writes on stays where they read.
  await page.keyboard.type("Two");
  await page.keyboard.press("PageUp");
  await isAt(page, end - one);
  await page.keyboard.type(" words");
  await expect(messageBox(page)).toHaveValue("Two words");
  await isAt(page, end - one);
});
