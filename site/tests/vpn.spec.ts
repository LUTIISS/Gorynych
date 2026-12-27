import { expect, type Page, test } from "@playwright/test";
import { texts } from "../src/text.ts";
import { complaints } from "./steps.ts";

// The kill switch in its window: three agents write, and the shield in the menu bar switches the VPN off and on.

const { news, looks } = texts.ru;
const [title, words, hint] = news.items.vpn as [string, string, string];
const item = (page: Page) => page.locator("[data-news=vpn]");
const room = (page: Page) => item(page).locator(".room");
const shield = (page: Page) => room(page).getByRole("switch", { name: "VPN" });
const goOn = (page: Page) => room(page).getByRole("button", { name: "Продолжить без VPN" });
const line = (page: Page) => room(page).locator("[data-part=line]");
/** What each of the three has written so far, its paragraphs in one line. */
const letters = (page: Page) =>
  room(page).locator("[data-part=letter]").evaluateAll((all) => all.map((one) => [...one.querySelectorAll("p")].flatMap(({ textContent }) => textContent || []).join(" ")));
const nows = (page: Page) => room(page).locator("[data-part=now]").allTextContents();
/** What can be read of the words beside the window. What only keeps its place is not read. */
const beside = (page: Page) => item(page).locator(".piece p").evaluate((one: HTMLElement) => one.innerText.replace(/\s+/g, " ").trim());

/** Where there is room the windows take turns, and this one is not the first. */
async function open(page: Page) {
  const own = item(page).getByRole("button", { name: title });
  if (await own.count()) await own.click();
}

async function come(page: Page) {
  await page.goto("/");
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator(".wardrobe")).toBeVisible();
  await open(page);
  await item(page).locator(".pane").scrollIntoViewIfNeeded();
  await expect(shield(page)).toBeVisible();
}
/** All of them have got further than this. */
const goFurther = (page: Page, than: string[]) =>
  expect.poll(async () => (await letters(page)).every((words, place) => words.length > than[place]!.length && words.startsWith(than[place]!)), { message: "they write on" }).toBe(true);

test("without the VPN all three stop in the middle of a word, and with it they go on from that very letter", async ({ page }) => {
  const all = complaints(page);
  await come(page);
  await goFurther(page, await letters(page));
  expect(await nows(page)).toEqual(["Пишет", "Пишет", "Пишет"]);
  await shield(page).click();
  await expect(shield(page)).toHaveAttribute("aria-checked", "false");
  await expect(line(page)).toContainText("VPN отключился, агенты на паузе.");
  expect(await nows(page)).toEqual(["На паузе", "На паузе", "На паузе"]);
  const held = await letters(page);
  for (const words of held) expect(words).toMatch(/\p{L}{2}$/u);
  await page.waitForTimeout(700);
  expect(await letters(page), "not one letter more").toEqual(held);

  await shield(page).click();
  await expect(shield(page)).toHaveAttribute("aria-checked", "true");
  await expect(line(page)).toHaveCount(0);
  await goFurther(page, held);
  // The word goes on where it was broken off.
  for (const [place, words] of (await letters(page)).entries()) expect(words.slice(held[place]!.length)).toMatch(/^\p{L}/u);
  expect(all).toEqual([]);
});

test("the words of the page stop as well, keep their place, and are finished afterwards", async ({ page }) => {
  await come(page);
  await expect.poll(() => beside(page)).toContain(hint);
  const box = () => item(page).locator(".piece").evaluate((one) => one.getBoundingClientRect().height);
  const high = await box();
  await shield(page).click();
  expect(await beside(page)).toBe(words.slice(0, words.indexOf(news.stop) + news.stop.length));
  expect(await beside(page), "in the middle of the word that says it").toMatch(/замерли на полусл$/);
  expect(await box()).toBe(high);
  await shield(page).click();
  await expect.poll(() => beside(page), { timeout: 15_000 }).toBe(`${words} ${hint}`);
});

test("somebody may let them go on without the VPN, and that counts until it has been back", async ({ page }) => {
  await come(page);
  await shield(page).click();
  const held = await letters(page);
  await goOn(page).click();
  await expect(line(page)).toHaveCount(0);
  await expect(shield(page), "the VPN is still off").toHaveAttribute("aria-checked", "false");
  await goFurther(page, held);
  await shield(page).click();
  await expect(line(page)).toHaveCount(0);
  await shield(page).click();
  await expect(line(page)).toBeVisible();
});

test("the VPN goes off by itself once in a while, and never again when the reader has taken it into the hand", async ({ page }) => {
  await come(page);
  await expect(shield(page)).toHaveAttribute("aria-checked", "false", { timeout: 15_000 });
  await expect(line(page)).toBeVisible();
  expect(await beside(page), "nobody takes the words away from whoever reads them").toContain(hint);
  // It is gone for four seconds, and on a busy machine for longer.
  await expect(shield(page)).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });
  await expect(line(page)).toHaveCount(0);

  await page.reload();
  await come(page);
  await shield(page).click();
  await shield(page).click();
  // Whoever still has the pointer or the keyboard there is left alone anyway.
  await page.mouse.move(0, 0);
  await shield(page).blur();
  // As long as an answer takes from its beginning to its end.
  const seen = await shield(page).evaluate(async (one) => {
    const all = new Set<string>();
    for (let left = 90; left > 0; left -= 1) {
      all.add(one.getAttribute("aria-checked")!);
      await new Promise((done) => setTimeout(done, 100));
    }
    return [...all];
  });
  expect(seen).toEqual(["true"]);
});

test("where nobody looks nothing is written, and whoever comes back to the window finds it as it was", async ({ page, isMobile }) => {
  await come(page);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(400);
  const before = await letters(page);
  await page.waitForTimeout(700);
  expect(await letters(page)).toEqual(before);
  if (isMobile) return;
  await item(page).locator(".pane").scrollIntoViewIfNeeded();
  await shield(page).click();
  await page.locator("[data-news=history] h3 button").click();
  await open(page);
  await expect(shield(page)).toHaveAttribute("aria-checked", "true");
  await expect(line(page)).toHaveCount(0);
  expect(await beside(page)).toBe(`${words} ${hint}`);
});

test("for those who want no motion all of it is there, and the shield does the same", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await come(page);
  const whole = await letters(page);
  expect(whole.map((words) => words.length > 200)).toEqual([true, true, true]);
  await shield(page).click();
  await expect(line(page)).toBeVisible();
  const held = await letters(page);
  for (const [place, words] of held.entries()) {
    expect(whole[place]).toMatch(new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\p{L}`, "u"));
  }
  expect(await beside(page)).toMatch(/замерли на полусл$/);
  await shield(page).click();
  expect(await letters(page)).toEqual(whole);
  expect(await beside(page)).toBe(`${words} ${hint}`);
  expect(await room(page).evaluate((host) => host.shadowRoot!.getAnimations().length)).toBe(0);
});

test("the keyboard does all of it, and those who listen are told", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has no keys");
  await come(page);
  await shield(page).focus();
  await page.keyboard.press("Space");
  await expect(shield(page)).toHaveAttribute("aria-checked", "false");
  await expect(room(page).getByRole("status")).toHaveText("VPN отключился, агенты на паузе. Включится, и они продолжат сами.");
  await goOn(page).focus();
  await page.keyboard.press("Enter");
  await expect(line(page)).toHaveCount(0);
  await expect(shield(page), "the button is gone, and the keyboard is where all of it began").toBeFocused();
  await expect(room(page).getByRole("status")).toHaveText("");
});

test("whoever sits on the window stops in the middle of a jump, and lands when they go on", async ({ page, isMobile }) => {
  test.skip(isMobile, "on a phone nobody sits there");
  await come(page);
  const place = page.locator(".ledge[data-ledge=news]");
  await place.evaluate((one) => scrollTo({ top: one.getBoundingClientRect().top + scrollY - innerHeight * 0.4, behavior: "instant" }));
  const him = place.locator(".walker");
  await expect(him).toBeVisible();
  const feet = () => him.locator("svg").evaluate((one) => Math.max(...[...one.querySelectorAll("path")].map((path) => path.getBoundingClientRect()).filter(({ width }) => width > 0).map(({ bottom }) => bottom)));
  await expect(him).not.toHaveClass(/comes/);
  const before = await feet();
  await shield(page).click();
  await expect(him).toHaveClass(/held/);
  const up = await feet();
  expect(up).toBeLessThan(before - 4);
  await him.click();
  // Longer than his little thing takes.
  await page.waitForTimeout(2300);
  expect(await him.locator("svg").getAttribute("data-pose"), "not even a press moves him").toBe("done");
  expect(await feet()).toBe(up);
  await page.getByRole("button", { name: looks.next }).evaluate((one: HTMLElement) => one.click());
  await expect(him, "and neither does another one in his place").toHaveClass(/held/);
  await shield(page).click();
  await expect(him).not.toHaveClass(/held/);
  await expect.poll(feet).toBeGreaterThan(before - 4);
});

test("whoever turns a tablet while the VPN is off finds the words whole again, and a window in which all goes on", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has the same side both ways");
  await page.setViewportSize({ width: 834, height: 1112 });
  await come(page);
  await shield(page).click();
  expect(await beside(page)).toMatch(/замерли на полусл$/);
  await page.setViewportSize({ width: 1112, height: 834 });
  await expect(item(page).getByRole("button", { name: title })).toBeVisible();
  await open(page);
  await expect(shield(page)).toHaveAttribute("aria-checked", "true");
  expect(await beside(page)).toBe(`${words} ${hint}`);
});
