import { expect, type Page, test } from "@playwright/test";
import { deeds } from "../src/looks.ts";
import { texts } from "../src/text.ts";
import { complaints } from "./steps.ts";

// Gingerbreads that can be taken into the hand. What the engine does with them is tried in its workshop; here it counts when it comes.

const words = texts.ru.deeds;
const bread = (page: Page, name: (typeof deeds)[number]) => page.getByRole("button", { name: words.names[name] });

test("gingerbreads are pictures until somebody reaches for one, and only then their engine comes", async ({ page, isMobile }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  // The table is there from the beginning: they lie on it.
  const engine = () => asked.filter((path) => /\/things\/(things\.js|room\/(?!table))/.test(path));
  const all = complaints(page);
  await page.goto("/");
  await page.locator("#deeds").scrollIntoViewIfNeeded();
  await expect(bread(page, "fish")).toBeVisible();
  // One of them is for wide tables only.
  const seen = isMobile ? deeds.length - 1 : deeds.length;
  await expect(page.locator(".tray").getByRole("button")).toHaveCount(seen);
  const pictures = page.locator(".deeds img").filter({ visible: true });
  await expect.poll(() => pictures.evaluateAll((all) => all.filter((one) => (one as HTMLImageElement).naturalWidth > 0).length)).toBe(1 + seen);
  expect(engine()).toEqual([]);

  await bread(page, "fish").click();
  const window = page.locator("dialog.thing-window");
  await expect(window).toBeVisible();
  await expect(window.getByRole("heading")).toHaveText(words.names.fish);
  expect(engine().filter((path) => path.endsWith("things.js"))).toHaveLength(1);
  await page.keyboard.press("Escape");
  await expect(window).toBeHidden();
  await expect(bread(page, "fish")).toBeFocused();
  expect(all).toEqual([]);
});

test("without their engine the gingerbreads stay pictures, and the next one who reaches for them asks for it again", async ({ page }) => {
  let times = 0;
  await page.route("**/things/things.js", async (route) => {
    times += 1;
    if (times === 1) await route.abort();
    else await route.fallback();
  });
  await page.goto("/");
  await bread(page, "head").scrollIntoViewIfNeeded();
  await bread(page, "head").dispatchEvent("click");
  await expect.poll(() => times).toBe(1);
  await expect(page.locator("dialog.thing-window")).toHaveCount(0);
  await page.waitForTimeout(200);
  await bread(page, "head").dispatchEvent("click");
  await expect(page.locator("dialog.thing-window")).toBeVisible();
});
