import { expect, type Page, test } from "@playwright/test";
import { heroes } from "../src/looks.ts";
import { texts } from "../src/text.ts";
import { complaints } from "./steps.ts";

// The companion on his way: he is met in several places of the page, and in each of them he stands on something that is there.

const { looks, out } = texts.ru;
const walker = (page: Page) => page.locator(".walker");
const ledge = (page: Page, name: string) => page.locator(`.ledge[data-ledge=${name}]`);
const pose = (page: Page) => walker(page).locator("svg").getAttribute("data-pose");
/** Beside the stove there is room for him only where the page is wide, and the stove is hidden with its ledge elsewhere. */
const placesOf = (page: Page) => page.locator(".ledge").evaluateAll((all) => all.filter((one) => one.getClientRects().length > 0).map((one) => (one as HTMLElement).dataset.ledge!));

/** The rooms come when somebody is near them. */
async function come(page: Page) {
  await page.goto("/");
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator(".wardrobe")).toBeVisible();
}

/** Until his place is in the middle of the browser, or as far up as the page goes. */
async function goTo(page: Page, name: string) {
  await ledge(page, name).evaluate((one) => scrollTo({ top: one.getBoundingClientRect().top + scrollY - innerHeight * 0.6, behavior: "instant" }));
  await expect(ledge(page, name).locator(".walker")).toBeAttached();
  // One of them never comes to an end: somebody has an eye on the fire.
  await walker(page).evaluate((one) =>
    Promise.all(one.getAnimations({ subtree: true }).filter(({ effect }) => effect!.getComputedTiming().iterations !== Number.POSITIVE_INFINITY).map(({ finished }) => finished)),
  );
}

test("he is met on the way, one of him at a time, and stands on what is there", async ({ page, isMobile }) => {
  const all = complaints(page);
  await come(page);
  const places = await placesOf(page);
  expect(places).toEqual(isMobile ? ["deeds", "tea", "asked", "yours"] : ["deeds", "news", "tea", "oven", "asked", "yours"]);
  for (const name of places) {
    await goTo(page, name);
    await expect(walker(page)).toHaveCount(1);
    const [feet, line] = await Promise.all([walker(page), ledge(page, name)].map((one) => one.evaluate((one) => one.getBoundingClientRect().bottom)));
    expect(feet, name).toBeCloseTo(line!, 0);
  }
  // Whoever is somewhere else has nobody standing there.
  await page.evaluate(() => scrollTo(0, 0));
  await expect(walker(page)).toHaveCount(0);
  expect(all).toEqual([]);
});

test("he sits on the window with what is new, and as long as his own desktop is in it he is there and not on it", async ({ page, isMobile }) => {
  test.skip(isMobile, "on a phone the windows lie beside each other");
  await come(page);
  await page.locator("#news").scrollIntoViewIfNeeded();
  await expect(page.locator("[data-news=desk] .room")).toBeAttached();
  await page.evaluate(() => scrollTo({ top: document.querySelector("#news .fresh")!.getBoundingClientRect().top + scrollY - innerHeight * 0.45, behavior: "instant" }));
  const expectOn = async (name: string) => {
    await expect(ledge(page, "news").locator(".walker")).toBeVisible();
    const [feet, top] = await Promise.all([walker(page).evaluate((one) => one.getBoundingClientRect().bottom), page.locator(`[data-news=${name}] .pane`).evaluate((one) => one.getBoundingClientRect().top)]);
    expect(feet).toBeCloseTo(top!, 0);
  };
  await expectOn("mind");
  await page.locator("[data-news=desk] h3 button").click();
  await expect(walker(page)).toHaveCount(0);
  await page.locator("[data-news=history] h3 button").click();
  await expectOn("history");
});

test("a press makes him do his little thing, and then he is as he was", async ({ page }) => {
  await come(page);
  await goTo(page, "tea");
  expect(await pose(page)).toBe("rests");
  await walker(page).click();
  expect(await pose(page)).toBe("works");
  await expect.poll(() => pose(page)).toBe("rests");
});

test("whoever is made of snow keeps away from the fire and has an eye on it, and all the others sit down beside it", async ({ page }) => {
  await come(page);
  await goTo(page, "yours");
  await expect(walker(page)).toHaveClass(/shy/);
  const right = () => walker(page).evaluate((one) => one.getBoundingClientRect().right);
  /** Which way she looks: to the fire, or away from it. */
  const way = () => walker(page).locator("svg").evaluate((one) => Math.sign(new DOMMatrix(getComputedStyle(one).transform).a));
  const far = await right();
  expect(await way()).toBe(1);
  await expect.poll(way, { timeout: 8000 }).toBe(-1);
  // Everybody knows what a fire does to her.
  await walker(page).click();
  expect(await pose(page)).toBe("spent");
  await page.getByRole("button", { name: looks.next }).evaluate((one: HTMLElement) => one.click());
  expect(await pose(page)).toBe("sits");
  await expect.poll(right).toBeGreaterThan(far + 5);
});

test("whoever is chosen in the wardrobe goes for a walk", async ({ page }) => {
  await come(page);
  await goTo(page, "deeds");
  const before = await walker(page).innerHTML();
  await page.getByRole("button", { name: looks.next }).evaluate((one: HTMLElement) => one.click());
  expect(await walker(page).innerHTML()).not.toBe(before);
});

test("an answer that is opened makes him glad, and he looks after whoever goes on", async ({ page }) => {
  await come(page);
  await goTo(page, "asked");
  expect(await pose(page)).toBe("needed");
  await page.locator("#asked summary").first().click();
  await expect.poll(() => pose(page)).toBe("done");
  await expect(walker(page)).not.toHaveClass(/after/);
  await ledge(page, "asked").evaluate((one) => scrollBy({ top: one.getBoundingClientRect().top - innerHeight * 0.08, behavior: "instant" }));
  await expect(walker(page)).toHaveClass(/after/);
});

test("whoever has let him out does not meet him as well, and whoever has sent him away does not meet him again", async ({ page, isMobile }) => {
  await come(page);
  if (!isMobile) await page.locator("[data-news=desk] h3 button").click();
  await page.locator("[data-news=desk] .pane").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: out.let }).click();
  await goTo2(page, "tea");
  await expect(walker(page)).toHaveCount(0);
  const him = page.getByRole("complementary", { name: out.label });
  await him.getByRole("button", { name: out.goOn }).click();
  if (!isMobile) await him.getByRole("button", { name: out.label, exact: true }).hover();
  await him.getByRole("button", { name: out.hide }).click();
  await goTo2(page, "asked");
  await expect(walker(page)).toHaveCount(0);
});

const goTo2 = async (page: Page, name: string) => {
  await ledge(page, name).evaluate((one) => scrollTo({ top: one.getBoundingClientRect().top + scrollY - innerHeight * 0.6, behavior: "instant" }));
  await page.waitForTimeout(500);
};

test("for those who want no motion he simply stands there", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await come(page);
  await goTo(page, "tea");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

/** From the left end of what is drawn to the right one, wherever he looks. */
const reach = (page: Page) =>
  walker(page).evaluate((one) => {
    const all = [...one.querySelectorAll("path")].map((path) => path.getBoundingClientRect()).filter(({ width }) => width > 0);
    return [Math.min(...all.map(({ left }) => left)), Math.max(...all.map(({ right }) => right))] as const;
  });

test("nobody stands half outside, however wide he is and however narrow the phone", async ({ browser }, info) => {
  test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
  test.setTimeout(120_000);
  for (const [width, height] of [[320, 568], [360, 640], [430, 932]] as const) {
    const page = await browser.newPage({ viewport: { width, height }, locale: "ru-RU", baseURL: info.project.use.baseURL });
    await come(page);
    for (const name of ["yours", "tea"]) {
      await goTo(page, name);
      for (const _ of heroes) {
        const [left, right] = await reach(page);
        const who = await page.locator("[data-says=who]").textContent();
        expect(left, `${who} at ${name}, ${width} wide`).toBeGreaterThanOrEqual(0);
        expect(right, `${who} at ${name}, ${width} wide`).toBeLessThanOrEqual(width);
        await page.getByRole("button", { name: looks.next }).evaluate((one: HTMLElement) => one.click());
      }
    }
    await page.close();
  }
});

test("he never stands over words or a button, however large the browser is", async ({ browser }, info) => {
  test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
  test.setTimeout(150_000);
  for (const [width, height] of [[360, 640], [390, 844], [667, 375], [768, 1024], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]] as const) {
    const page = await browser.newPage({ viewport: { width, height }, locale: "ru-RU", baseURL: info.project.use.baseURL });
    await come(page);
    for (const name of await placesOf(page)) {
      await goTo(page, name);
      const under = await walker(page).evaluate((one) => {
        const him = one.querySelector("svg g, svg path")!.closest("svg")!;
        const box = [...him.querySelectorAll("path")].map((path) => path.getBoundingClientRect());
        const [left, right, top, bottom] = [Math.min(...box.map(({ left }) => left)), Math.max(...box.map(({ right }) => right)), Math.min(...box.map(({ top }) => top)), Math.max(...box.map(({ bottom }) => bottom))];
        const words = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
        const found: string[] = [];
        const isUnder = (one: DOMRect) => one.width > 0 && one.left < right - 1 && one.right > left + 1 && one.top < bottom - 1 && one.bottom > top + 1;
        for (let node = words.nextNode(); node; node = words.nextNode()) {
          if (!node.textContent!.trim() || node.parentElement!.closest("style, .unseen, .stage")) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          if ([...range.getClientRects()].some(isUnder)) found.push(node.textContent!.trim().slice(0, 30));
        }
        for (const key of document.querySelectorAll("main :is(button, a, summary):not(.walker)")) if (!key.closest(".stage") && isUnder(key.getBoundingClientRect())) found.push(`key ${key.textContent!.trim().slice(0, 30)}`);
        return { found, isInside: left >= 0 && right <= innerWidth };
      });
      expect(under, `${name} at ${width}x${height}`).toEqual({ found: [], isInside: true });
    }
    await page.close();
  }
});
