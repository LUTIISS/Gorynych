import { expect, type Page, test } from "@playwright/test";
import { texts } from "../src/text.ts";
import { complaints } from "./steps.ts";

// How hard an agent thinks: the panel over the field with its five steps, and whom a choice counts for.

const { news } = texts.ru;
const [title] = news.items.mind as [string];
const item = (page: Page) => page.locator("[data-news=mind]");
const room = (page: Page) => item(page).locator(".room");
const steps = (page: Page) => room(page).getByRole("radiogroup", { name: "Сколько думать" });
const step = (page: Page, name: string) => steps(page).getByRole("radio", { name, exact: true });
const forAll = (page: Page) => room(page).getByRole("button", { name: "Так во всех новых чатах" });
const asUsual = (page: Page) => room(page).getByRole("button", { name: "Как обычно" });
const beside = (page: Page) => room(page).locator("[data-part=button]");
/** How many of the stairs are filled. */
const filled = (page: Page) =>
  steps(page)
    .locator("label > span[style]")
    .evaluateAll((all) => {
      const colours = all.map((one) => getComputedStyle(one).backgroundColor);
      return colours.filter((colour) => colour === colours[0]).length;
    });

async function come(page: Page) {
  await page.goto("/");
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator(".wardrobe")).toBeVisible();
  await item(page).locator(".pane").scrollIntoViewIfNeeded();
  await expect(step(page, "Medium")).toBeChecked();
}

test("a press on Max fills all the stairs, and the panel and the button beside the field say what that means", async ({ page }) => {
  const all = complaints(page);
  await come(page);
  await expect(steps(page).getByRole("radio")).toHaveCount(5);
  await expect(room(page)).toContainText("Так настроен Claude Code.");
  await expect(beside(page)).toContainText("Medium");
  expect(await filled(page)).toBe(2);
  await step(page, "Max").check();
  await expect(step(page, "Max")).toBeChecked();
  expect(await filled(page)).toBe(5);
  await expect(room(page)).toContainText("Думает столько, сколько может.");
  await expect(room(page)).toContainText("Только в этом чате. Обычно Opus 5.6 · Medium.");
  await expect(beside(page)).toContainText("Max");
  await step(page, "Low").check();
  expect(await filled(page)).toBe(1);
  await expect(room(page)).toContainText("Быстро и коротко, для простых дел.");
  expect(all).toEqual([]);
});

test("one more press makes it the usual one, another step is measured by that, and there is a way back", async ({ page }) => {
  await come(page);
  await step(page, "Max").check();
  await forAll(page).click();
  await expect(room(page)).toContainText("Теперь так обычно");
  await expect(step(page, "Max")).toBeChecked();
  await expect(forAll(page)).toHaveCount(0);
  await step(page, "High").check();
  await expect(room(page)).toContainText("Только в этом чате. Обычно Opus 5.6 · Max.");
  await asUsual(page).click();
  await expect(step(page, "Max")).toBeChecked();
  await expect(beside(page)).toContainText("Max");
  await expect(room(page)).toContainText("Теперь так обычно");
  await expect(room(page)).not.toContainText("%");
});

test("the step that the program takes anyway is a choice as well, and can be given back", async ({ page }) => {
  await come(page);
  await step(page, "Max").check();
  await step(page, "Medium").check();
  await expect(room(page)).toContainText("Выбрано для этого чата.");
  await asUsual(page).click();
  await expect(room(page)).toContainText("Так настроен Claude Code.");
  await expect(step(page, "Medium")).toBeChecked();
  await expect(asUsual(page)).toHaveCount(0);
});

test("the arrows go up and down the stairs, the Tab key goes on to what can be done with the choice, and those who listen are told", async ({ page, isMobile, browserName }) => {
  test.skip(isMobile, "a phone has no keys");
  await come(page);
  await step(page, "Medium").focus();
  await page.keyboard.press("ArrowRight");
  await expect(step(page, "High")).toBeChecked();
  await expect(step(page, "High")).toBeFocused();
  await expect(room(page).getByRole("status")).toHaveText("Думает дольше и больше проверяет. Только в этом чате. Обычно Opus 5.6 · Medium.");
  if (browserName === "webkit") await forAll(page).focus();
  else await page.keyboard.press("Tab");
  await expect(forAll(page)).toBeFocused();
  await page.keyboard.press("Enter");
  // The button is gone, and the keyboard is where it can go on.
  await expect(step(page, "High")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(step(page, "Medium")).toBeFocused();
  await expect(room(page)).toContainText("Обычно Opus 5.6 · High.");
});

test("whoever comes back to the window finds it as nobody had touched it", async ({ page, isMobile }) => {
  test.skip(isMobile, "on a phone the windows lie beside each other");
  await come(page);
  await step(page, "Max").check();
  await forAll(page).click();
  await page.locator("[data-news=history] h3 button").click();
  await item(page).getByRole("button", { name: title }).click();
  await expect(step(page, "Medium")).toBeChecked();
  await expect(room(page)).toContainText("Так настроен Claude Code.");
  await expect(room(page).getByRole("status")).toHaveText("");
});

test("the panel stands right over its button and inside of its window, however low that is", async ({ browser }, info) => {
  test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
  for (const [width, height] of [[320, 568], [390, 844], [834, 1112], [1000, 700], [1180, 820], [1440, 900], [1920, 1080]] as const) {
    const page = await browser.newPage({ viewport: { width, height }, locale: "ru-RU", baseURL: info.project.use.baseURL, reducedMotion: "reduce" });
    await come(page);
    for (const name of ["Medium", "Max"]) {
      await step(page, name).check();
      const found = await room(page).evaluate((host) => {
        const root = host.shadowRoot!;
        const rect = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
        const window = root.querySelector(".window")?.getBoundingClientRect() ?? host.getBoundingClientRect();
        const [panel, button, foot, scale] = ["panel", "button", "foot", "scale"].map((part) => rect(`[data-part=${part}]`)) as [DOMRect, DOMRect, DOMRect, DOMRect];
        const size = button.height / (root.querySelector("[data-part=button]") as HTMLElement).offsetHeight;
        return {
          over: (button.top - panel.bottom) / size,
          aside: Math.round((button.left - panel.left) / size),
          isInside: panel.top >= window.top && panel.left >= window.left && panel.right <= window.right,
          isWhole: foot.bottom <= panel.bottom && scale.top >= panel.top,
        };
      });
      expect(found, `${name} at ${width}x${height}`).toEqual({ over: expect.closeTo(8, -0.4), aside: width < 1000 ? expect.any(Number) : 0, isInside: true, isWhole: true });
    }
    await page.close();
  }
});
