import { cp, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { goTo, moments } from "../scenes/film.ts";
import { difference } from "../scenes/pictures.ts";
import { product } from "../src/product.ts";
import { type SceneName, sceneNames, text } from "../src/text.ts";
import { complaints, expectSeen, isSeen, open } from "./steps.ts";

const site = join(import.meta.dirname, "..");
const plain = (words: string) => new RegExp(words.replace(/[.?*+()«»]/g, ".").replaceAll(" ", "\\s"));
const heading = (page: Page, name: SceneName) =>
  page.getByRole("heading", { name: plain(text.scenes[name].title) });

/** What the window has to show when the words of a scene have come to rest. */
const shows: Record<SceneName, string[]> = {
  answers: ["Claude", "пустого"],
  check: ["Принято", "Codex", "месте."],
  asks: ["Claude просит разрешения", "git push origin main", "Разрешить"],
  phone: ["Claude просит разрешения", "Разрешить"],
  above: ["Доска", "Письмо о заказе", "Codex ждёт ответа"],
  limits: ["Подписки", "Max 20x"],
  yours: [],
};

test("the page opens without a complaint, asks nobody else and leaves nothing behind", async ({ page, context, baseURL }) => {
  const all = complaints(page);
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await open(page);
  for (const moment of Object.values(moments)) await goTo(page, moment, 300);
  expect(all).toEqual([]);
  expect(asked.filter((address) => !address.startsWith(baseURL!) && !address.startsWith("data:"))).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("every scene can be reached by scrolling, and the window shows what its words say", async ({ page }) => {
  await open(page);
  for (const name of sceneNames) {
    await goTo(page, moments[name]);
    await expect(heading(page, name)).toBeInViewport({ ratio: 1 });
    for (const words of shows[name]) await expectSeen(page, words);
  }
  expect(await isSeen(page, "Подписки"), "the window is folded up at the end").toBe(false);
  await expect(page.getByRole("link", { name: plain(text.download) }).last()).toBeInViewport({ ratio: 1 });
});

test("with the keyboard alone one comes from the first scene to the last", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has no Page Down");
  await open(page);
  const met = new Set<string>();
  await page.locator("body").press("Tab");
  for (let press = 0; press < 40; press += 1) {
    for (const name of sceneNames) {
      const isHere = await heading(page, name).evaluate((one) => {
        const { top, bottom } = one.getBoundingClientRect();
        return top >= 0 && bottom <= innerHeight;
      });
      if (isHere) met.add(name);
    }
    await page.keyboard.press("PageDown");
    await page.waitForTimeout(260);
  }
  expect([...met]).toEqual(sceneNames);
});

test("the Tab key leads from the download over the prepared questions to the end, and into nothing else", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "webkit", "Safari goes to links only when the person has asked for it");
  await open(page);
  await expect(page.getByRole("button", { name: "Напиши тест" })).toBeVisible();
  const way: string[] = [];
  for (let press = 0; press < 9; press += 1) {
    await page.keyboard.press("Tab");
    way.push(
      await page.evaluate(() => {
        let at = document.activeElement;
        while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
        return at?.textContent?.replace(/\s/g, " ") ?? "";
      }),
    );
  }
  expect(way.slice(0, 8)).toEqual([
    text.skip,
    text.download,
    text.source,
    "Как лучше починить?",
    "Напиши тест",
    "Что ещё сломается?",
    text.download,
    text.full,
  ]);
});

test("a prepared question is answered by all three, and the bars of those who write move and come to rest", async ({ page }) => {
  await open(page);
  const question = page.getByRole("button", { name: "Напиши тест" });
  await expect(question).toBeVisible();
  const says = () => page.locator(".stage [role=status]").textContent();
  const bars = () =>
    page.locator(".bars path").evaluateAll((paths) => paths.map((path) => path.getAttribute("d")).join());
  await page.waitForTimeout(2500);
  const still = await bars();
  await question.press("Enter");
  await expect.poll(bars, { message: "the bars move" }).not.toBe(still);
  await expect(question).toHaveCount(0);
  for (const words of ["Именно", "проходят."]) await expect.poll(says).toContain(words);
  await expect.poll(bars, { message: "the bars are still again" }).toBe(still);
  // The next question can be asked, and the keyboard is there already.
  await expect(page.getByRole("button", { name: "Что ещё сломается?" })).toBeFocused();
  await page.getByRole("button", { name: "Как лучше починить?" }).press("Enter");
  await expect.poll(says).toContain("Верны оба способа");
});

test("whoever scrolls back finds the first screen as it was", async ({ page }) => {
  await open(page);
  await page.waitForTimeout(3000);
  const before = await page.screenshot();
  for (const moment of [4.8, 6.95, 9, 12]) await goTo(page, moment, 400);
  await goTo(page, 0, 1200);
  expect(await difference(page, before, await page.screenshot())).toBeLessThan(0.002);
});

test("nothing goes past the edge and nothing lies on the words, from 360 to 1920 pixels and on the side", async ({ browser }, info) => {
  test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
  test.setTimeout(240_000);
  const sizes = [
    [360, 560],
    [375, 667],
    [390, 664],
    [430, 739],
    [667, 375],
    [844, 390],
    [768, 1024],
    [820, 1180],
    [1024, 768],
    [1180, 820],
    [1280, 720],
    [1440, 900],
    [1920, 1080],
    [1440, 1400],
  ];
  for (const [width, height] of sizes) {
    const page = await browser.newPage({ viewport: { width: width!, height: height! } });
    await page.goto(info.project.use.baseURL!);
    await page.waitForFunction(() => document.querySelectorAll(".screen").length > 5);
    for (const name of sceneNames) {
      await goTo(page, moments[name], 350);
      const found = await page.evaluate((name) => {
        const box = (one: Element) => one.getBoundingClientRect();
        const words = box(document.querySelector(`#${name} .words`)!);
        const frame = box(document.querySelector(".window")!);
        const beside = document.documentElement.dataset.words === "beside";
        const strip = Number.parseFloat(document.documentElement.style.getPropertyValue("--strip"));
        return {
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          left: words.left,
          right: innerWidth - words.right,
          top: words.top,
          // At the end the window is the mark, and stands above the words or beside them.
          free: beside ? frame.left - words.right : name === "yours" ? words.top - frame.bottom : frame.top - strip - words.bottom,
          inside: innerWidth - frame.right,
        };
      }, name);
      const where = `${name} at ${width}x${height}`;
      expect(found.over, `${where}: wider than the browser`).toBeLessThanOrEqual(0);
      expect(Math.min(found.left, found.right), `${where}: the words at the side`).toBeGreaterThanOrEqual(16);
      expect(found.top, `${where}: the words at the top`).toBeGreaterThanOrEqual(16);
      expect(found.free, `${where}: the words and the window`).toBeGreaterThanOrEqual(4);
      expect(found.inside, `${where}: the window`).toBeGreaterThanOrEqual(8);
    }
    await page.close();
  }
});

test("everything that can be pressed is large enough for a finger", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page);
  for (const link of await page.getByRole("link").all()) {
    if (!(await link.isVisible())) continue;
    expect((await link.boundingBox())!.height, (await link.textContent())!).toBeGreaterThanOrEqual(44);
  }
  for (const chip of await page.getByRole("button").all()) expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(40);
});

test("nobody is kept out: axe finds nothing in any scene, nor on the page without motion", async ({ page, browser }) => {
  await open(page);
  for (const name of sceneNames) {
    await goTo(page, moments[name]);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const told = violations.map(({ id, nodes }) => `${name}: ${id} ${nodes.map(({ html }) => html.slice(0, 120)).join()}`);
    expect(told).toEqual([]);
  }
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const still = await context.newPage();
  await still.goto(new URL("/", page.url()).href);
  const { violations } = await new AxeBuilder({ page: still }).analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);
  await context.close();
});

test("if the script does not come, the page still says everything with words and pictures", async ({ page }) => {
  await page.route("**/site.js", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator(".stage")).toBeHidden();
  await expect(page.getByRole("img", { name: plain(text.scenes.answers.picture) })).toBeVisible();
});

for (const [who, options] of [
  ["without scripts", { javaScriptEnabled: false }],
  ["for those who want no motion", { reducedMotion: "reduce" }],
] as const) {
  test(`${who} it is a plain page: every scene has its words and its picture`, async ({ browser, baseURL }, info) => {
    const { viewport, isMobile, userAgent, deviceScaleFactor } = info.project.use;
    const page = await browser.newPage({ viewport, isMobile, userAgent, deviceScaleFactor, ...options });
    const all = complaints(page);
    await page.goto(baseURL!);
    await expect(page.locator(".stage")).toBeHidden();
    for (const name of sceneNames) {
      await expect(heading(page, name)).toBeVisible();
      if (name === "yours") continue;
      const picture = page.getByRole("img", { name: plain(text.scenes[name].picture) });
      await picture.scrollIntoViewIfNeeded();
      await expect(picture).toHaveJSProperty("complete", true);
      await expect.poll(() => picture.evaluate((one: HTMLImageElement) => one.naturalWidth)).toBeGreaterThan(700);
      const { width, height } = (await picture.boundingBox())!;
      const real = await picture.evaluate((one: HTMLImageElement) => one.naturalWidth / one.naturalHeight);
      expect(width / height, "the picture is not pressed together").toBeCloseTo(real, 1);
    }
    await expect(page.getByRole("link", { name: plain(text.download) }).last()).toHaveAttribute("href", /releases\/latest/);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
    expect(all).toEqual([]);
    await page.close();
  });
}

test("a phone that has been turned shows the same as a page that was opened on its side", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page);
  await goTo(page, moments.phone);
  const onItsSide = { width: 734, height: 343 };
  await page.setViewportSize(onItsSide);
  const other = await page.context().newPage();
  await other.setViewportSize(onItsSide);
  await open(other);
  const seen = async (one: Page, moment: number) => {
    await one.bringToFront();
    await goTo(one, moment, 1500);
    return one.screenshot({ animations: "disabled" });
  };
  for (const moment of [moments.asks, moments.above, moments.yours]) {
    const [turned, opened] = [await seen(page, moment), await seen(other, moment)];
    expect(await difference(page, turned, opened), `at ${moment}`).toBeLessThan(0.01);
  }
});

test("the folder works from any place, also from the disk", async ({ page }) => {
  const folder = test.info().outputPath("Some folder", "страница");
  await cp(join(site, "dist"), folder, { recursive: true });
  const all = complaints(page);
  await open(page, pathToFileURL(join(folder, "index.html")).href);
  await goTo(page, moments.above);
  for (const words of shows.above) await expectSeen(page, words);
  expect(await page.evaluate(() => [...document.fonts].filter(({ status }) => status === "loaded").length)).toBeGreaterThan(3);
  expect(all).toEqual([]);
});

test("on a slow phone the first screen is there within two seconds and does not jump, and the script is small", async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName !== "chromium", "only Chrome can be slowed down");
  const weigh = async (name: string) => gzipSync(await readFile(join(site, "dist", name))).length / 1024;
  expect(await weigh("site.js")).toBeLessThan(80);
  expect(await weigh("index.html")).toBeLessThan(40);
  await page.setViewportSize({ width: 390, height: 664 });
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable");
  const slow = { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 };
  await session.send("Network.emulateNetworkConditions", slow);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto("/");
  await page.waitForTimeout(3500);
  const entries = <T extends PerformanceEntry>(type: string) =>
    page.evaluate(
      (type) =>
        new Promise<T[]>((done) => {
          const told = new PerformanceObserver((list) => done(list.getEntries().map((entry) => entry.toJSON())));
          told.observe({ type, buffered: true });
          setTimeout(() => done([]), 300);
        }),
      type,
    );
  const paints = await entries("largest-contentful-paint");
  const jumps = await entries<PerformanceEntry & { value: number }>("layout-shift");
  info.annotations.push({ type: "first screen", description: `${Math.round(paints.at(-1)!.startTime)} ms` });
  expect(paints.at(-1)!.startTime).toBeLessThan(2000);
  expect(jumps.reduce((sum, { value }) => sum + value, 0)).toBeLessThan(0.02);
});

test("the name and the address stand in one file only", async () => {
  test.skip(test.info().project.name !== "chrome");
  const skipped = /^(node_modules|dist|shots|test-results)\b|pnpm-lock/;
  const files = (await readdir(site, { recursive: true, withFileTypes: true }))
    .filter((one) => one.isFile())
    .map((one) => join(one.parentPath, one.name).slice(site.length + 1))
    .filter((path) => !skipped.test(path) && /\.(ts|css|html|json|yaml|svg)$/.test(path));
  expect(files.length).toBeGreaterThan(40);
  const told: string[] = [];
  for (const path of files) {
    const words = await readFile(join(site, path), "utf8");
    if (words.includes(product.name) || words.includes(product.repository)) told.push(path);
  }
  expect(told).toEqual(["src/product.ts"]);
  const page = await readFile(join(site, "dist/index.html"), "utf8");
  expect(page).toContain(`<title>${product.name}`);
  expect(page).not.toContain("%name%");
});
