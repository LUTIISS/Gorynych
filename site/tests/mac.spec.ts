import { expect, type Page, test } from "@playwright/test";
import { looks } from "../src/looks.ts";
import { folderOf } from "../src/page.ts";
import { type Language, languages, texts } from "../src/text.ts";
import { complaints } from "./steps.ts";

// The desktop of a Mac around the windows: what stands in the Dock and in the menu bar, and what changes there.

const text = texts.ru;
const inside = (page: Page, name: string) => page.locator(`[data-news=${name}] .room`);
/** What the app wears in the Dock over its own sign, by the name of the file. */
const worn = (page: Page, name: string) =>
  inside(page, name)
    .locator(".own img")
    .evaluateAll((all) => all.map((one) => /([^/]+)\.svg$/.exec((one as HTMLImageElement).src)![1]));

async function come(page: Page, address = "/") {
  await page.goto(address);
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator(".wardrobe")).toBeVisible();
  await expect(inside(page, "desk")).toBeAttached();
}
async function open(page: Page, name: keyof typeof text.news.items, language: Language = "ru") {
  const own = page.locator(`[data-news=${name}]`).getByRole("button", { name: texts[language].news.items[name][0]! });
  if (await own.count()) await own.click();
  await page.locator(`[data-news=${name}] .pane`).scrollIntoViewIfNeeded();
}

for (const language of languages) {
  const { desk } = texts[language];
  test(`every program in the Dock has its picture, and the calendar says the day of the menu bar: ${language}`, async ({ page }) => {
    const all = complaints(page);
    await come(page, `/${folderOf(language)}`);
    await open(page, "desk", language);
    const dock = inside(page, "desk").locator(".dock");
    await expect.poll(() => dock.locator("img").evaluateAll((all) => all.map((one) => (one as HTMLImageElement).naturalWidth))).toEqual(Array(8).fill(160));
    const day = (await dock.locator("span b").allTextContents()).join(" ");
    expect(day).toBe(`${desk.day} 24`);
    const clock = (await inside(page, "desk").locator(".time").textContent())!;
    expect(clock).toBe(desk.time.join(""));
    for (const word of day.split(" ")) expect(clock).toContain(word);
    // The files are always open, and besides them Safari and the app.
    await expect(dock.locator(".open")).toHaveCount(3);
    expect(all).toEqual([]);
  });
}

test("whoever listens hears what can be answered there, and nothing of what only stands around it", async ({ page, isMobile }) => {
  await come(page);
  await open(page, "desk");
  const heard = await inside(page, "desk").ariaSnapshot();
  expect(heard).toContain(text.desk.asks);
  expect(heard).toContain(text.desk.he);
  for (const drawn of ["Safari", "localhost", text.desk.shop, text.desk.mug, "24", "img"]) expect(heard).not.toContain(drawn);
  if (isMobile) return;
  await open(page, "history");
  const window = await inside(page, "history").ariaSnapshot();
  for (const drawn of ["Справка", "24 дек", "img"]) expect(window).not.toContain(drawn);
});

test("as long as somebody waits for a yes he has a letter in the menu bar as well", async ({ page }) => {
  await come(page);
  await open(page, "desk");
  const sign = (name: string) => inside(page, "desk").locator(`.bar .${name}`);
  await expect(sign("needed")).toBeVisible();
  await expect(sign("calm")).toBeHidden();
  await inside(page, "desk").getByRole("button", { name: text.desk.allow, exact: true }).click();
  await expect(sign("calm")).toBeVisible();
  await expect(sign("needed")).toBeHidden();
});

test("whoever lets them think as hard as they can has bought them hats, one for each head", async ({ page, isMobile }) => {
  test.skip(isMobile, "on a phone the window has no Dock");
  await come(page);
  await open(page, "mind");
  const step = (name: string) => inside(page, "mind").getByRole("radio", { name, exact: true });
  expect(await worn(page, "mind")).toEqual([]);
  await step("Max").check();
  expect(await worn(page, "mind")).toEqual(["hats"]);
  await expect.poll(() => inside(page, "mind").locator(".own img").evaluate((one: HTMLImageElement) => one.naturalWidth)).toBeGreaterThan(0);
  // A hat that was bought is not given back because of another theme.
  await page.locator("[data-look=stove]").evaluate((one: HTMLElement) => one.click());
  await expect.poll(() => worn(page, "history")).toEqual(["stove"]);
  expect(await worn(page, "mind")).toEqual(["hats"]);
  await page.locator("[data-look=graphite]").evaluate((one: HTMLElement) => one.click());
  await expect.poll(() => worn(page, "history")).toEqual([]);
  await step("High").check();
  expect(await worn(page, "mind")).toEqual([]);
  // Whoever comes back finds it as it was.
  await step("Max").check();
  await open(page, "history");
  await open(page, "mind");
  expect(await worn(page, "mind")).toEqual([]);
});

test("the app in the Dock goes with the theme, in every window, and also after the tablet was turned", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has the same side both ways");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await come(page);
  const wear = (look: (typeof looks)[number]) => page.locator(`[data-look=${look}]`).click();
  await wear("stove");
  for (const name of ["mind", "history", "vpn", "task", "desk"]) expect(await worn(page, name), name).toEqual(["stove"]);
  await wear("lake");
  expect(await worn(page, "history")).toEqual([]);
  await wear("village");
  await page.setViewportSize({ width: 834, height: 1112 });
  await expect.poll(() => worn(page, "desk")).toEqual(["hut"]);
});

test("the list of the tasks stands right under its field, however large the window is drawn", async ({ page }) => {
  for (const width of [1180, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await come(page);
    await open(page, "task");
    const found = await inside(page, "task").evaluate((host) => {
      const root = host.shadowRoot!;
      const [field, list] = ["[data-part=field]", "[style*='--radix-popper-available-height']"].map((one) => root.querySelector<HTMLElement>(one)!) as [HTMLElement, HTMLElement];
      const [over, under] = [field.getBoundingClientRect(), list.getBoundingClientRect()];
      const size = over.height / field.offsetHeight;
      return { below: (under.top - over.bottom) / size, aside: (under.left - over.left) / size, isAsWide: Math.abs(under.width - over.width) / size < 12 };
    });
    expect(found, `${width}`).toEqual({ below: expect.closeTo(6, -0.4), aside: expect.closeTo(0, -1), isAsWide: true });
  }
});

test("the shop stands whole in its window, and the mug is no wider than its half of the page", async ({ page }) => {
  await come(page);
  await open(page, "desk");
  const { mug, half, right } = await inside(page, "desk").evaluate((host) => {
    const [safari, first, svg] = [".safari", ".first", ".first > svg"].map((one) => host.shadowRoot!.querySelector(one)!.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
    return { mug: svg.width, half: first.width / 2, right: safari.right - svg.right };
  });
  expect(mug).toBeLessThan(half);
  expect(mug).toBeGreaterThan(half * 0.6);
  expect(right).toBeGreaterThan(20);
});
