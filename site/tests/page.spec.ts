import { execFile } from "node:child_process";
import { cp, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { goTo, moments } from "../scenes/film.ts";
import { detail, difference } from "../scenes/pictures.ts";
import { product } from "../src/product.ts";
import { languages, type SceneName, sceneNames, texts } from "../src/text.ts";
import { complaints, expectSeen, heads, isSeen, open, screens, watchHeads } from "./steps.ts";

const site = join(import.meta.dirname, "..");
const text = texts.ru;
const plain = (words: string) => new RegExp(words.replace(/[.?*+()«»]/g, ".").replace(/\s/g, "\\s+"));
const heading = (page: Page, name: SceneName) =>
  page.getByRole("heading", { name: plain(text.scenes[name].title) });

/** What the window has to show when the words of a scene have come to rest. */
const shows: Record<SceneName, string[]> = {
  answers: ["Claude", "пустого"],
  check: ["Принято", "Codex", "месте."],
  asks: ["Claude просит разрешения", "git push origin main", "Разрешить"],
  phone: ["Claude просит разрешения", "Разрешить"],
  terminal: ["Выгрузка заказов", "Кто продолжит", "Продолжить здесь"],
  above: ["Доска", "Письмо о заказе", "Codex ждёт ответа"],
  limits: ["Подписки", "Max 20x"],
  yours: [],
};
/** A question lies over its list, and the cards of the board fly by themselves. Otherwise there is one screen alone. */
const layers: Partial<Record<SceneName, number>> = { terminal: 2, above: 2, yours: 0 };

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
    expect(await screens(page), `screens in ${name}`).toBe(layers[name] ?? 1);
  }
  expect(await isSeen(page, "Подписки"), "the window is folded up at the end").toBe(false);
  await expect(page.getByRole("link", { name: plain(text.download) }).last()).toBeInViewport({ ratio: 1 });
});

test("only the person moves the page: wherever one stops, it stays", async ({ page }) => {
  await open(page);
  for (const name of [...sceneNames, "check", "answers"] as SceneName[]) {
    await goTo(page, moments[name], 0);
    const asked = await page.evaluate(() => scrollY);
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => scrollY), name).toBe(asked);
    // A browser may correct the place at once. The last scene has to begin where the browser does.
    const from = await page.locator("#yours").evaluate((one) => Math.abs(Math.round(one.getBoundingClientRect().top)));
    if (name === "yours") expect(from).toBe(0);
  }
});

test("a conversation from the terminal is found, somebody else takes it over, and what was said is there", async ({ page }) => {
  await open(page);
  await goTo(page, 8.04);
  for (const words of ["Из терминала", "Выгрузка заказов", "ждёт сообщения"]) await expectSeen(page, words);
  const island = (await page.locator(".island").boundingBox())!;
  // Where the head of the list is, well inside the phone.
  const clip = { x: island.x + island.width * 0.12, y: island.y + island.height, width: island.width * 0.5, height: 36 };
  expect(await detail(page, await page.screenshot({ clip }))).toBeGreaterThan(0.02);
  await goTo(page, 8.53);
  await expectSeen(page, "Кто продолжит");
  // The list is darker behind the question, but it is still there.
  expect(await detail(page, await page.screenshot({ clip }))).toBeGreaterThan(0.01);
  await goTo(page, 8.96);
  expect(await screens(page), "nothing lies over the chat").toBe(1);
  for (const words of ["Codex", "Прочёл", "проходит."]) await expectSeen(page, words);
  expect(await isSeen(page, "Кто продолжит")).toBe(false);
  // Claude has begun it, and Codex goes on.
  expect(await heads(page)).toEqual(["up", "in", "up"]);
});

test("the proverb is broken where one would pause, and the download is in sight, on every first screen", async ({ browser }, info) => {
  test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
  const good = [
    ["Одна голова хорошо, а три лучше"],
    ["Одна голова хорошо,", "а три лучше"],
    ["Одна голова", "хорошо,", "а три лучше"],
  ];
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    for (const [width, height] of [[360, 640], [390, 844], [834, 1194], [1024, 768], [1280, 720], [1440, 900]]) {
      const page = await browser.newPage({ viewport: { width: width!, height: height! }, reducedMotion });
      await page.goto(info.project.use.baseURL!);
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      const { lines, button } = await page.evaluate(() => {
        const letters = document.createTreeWalker(document.querySelector("h1")!, NodeFilter.SHOW_TEXT);
        const lines = new Map<number, string>();
        for (let node = letters.nextNode(); node; node = letters.nextNode()) {
          [...node.textContent!].forEach((letter, place) => {
            const range = document.createRange();
            range.setStart(node!, place);
            range.setEnd(node!, place + 1);
            const { top, width } = range.getBoundingClientRect();
            if (width > 0) lines.set(Math.round(top), (lines.get(Math.round(top)) ?? "") + letter);
          });
        }
        const buttons = [...document.querySelectorAll(".get")].map((one) => one.getBoundingClientRect());
        return { lines: [...lines.values()], button: buttons.find(({ width }) => width > 0)!.bottom };
      });
      const where = `${width}x${height}, ${reducedMotion}`;
      expect(good, where).toContainEqual(lines.map((line) => line.replace(/\s+/g, " ").trim()));
      expect(button, where).toBeLessThanOrEqual(height!);
      await page.close();
    }
  }
});

test("one head comes out and looks around alone, and then the other two join it", async ({ page }) => {
  const seen = await watchHeads(page);
  await page.goto("/");
  await expect.poll(seen).toContain("up up up");
  const told = await seen();
  const alone = told.indexOf("up, looks away away");
  expect(alone, told.join(" | ")).toBeGreaterThan(-1);
  // Nobody has written anything before all three were there.
  const together = told.indexOf("up up up");
  expect(together).toBeGreaterThan(alone);
  expect(told.slice(0, alone + 1).filter((one) => !one.endsWith("away away"))).toEqual([]);
});

test("whoever writes has its head in the window, and looks out again when it is done", async ({ page }) => {
  await page.goto("/");
  await expect.poll(() => heads(page), { message: "all three write", intervals: [50] }).toEqual(["in", "in", "in"]);
  await expect.poll(() => heads(page), { message: "all three are done" }).toEqual(["up", "up", "up"]);
  await page.getByRole("button", { name: "Напиши тест" }).press("Enter");
  await expect.poll(() => heads(page), { message: "a question calls them back", intervals: [50] }).toEqual(["in", "in", "in"]);
  await expect.poll(() => heads(page)).toEqual(["up", "up", "up"]);
});

test("the head that has to wait for a yes comes up and looks at the person until the yes is there", async ({ page }) => {
  await open(page);
  // Now and then one of them blinks, and that is over in a moment.
  const expectHeads = (all: string[]) => expect.poll(() => heads(page)).toEqual(all);
  // One works, one looks on, and the third one is not needed.
  await goTo(page, 4.3);
  await expectHeads(["in", "up", "away"]);
  await goTo(page, moments.asks);
  await expectHeads(["up, looks", "up", "away"]);
  await goTo(page, 6.6);
  await expectHeads(["up, looks", "up", "up"]);
  // The push has been worth a flame, and then all of them are as always.
  await goTo(page, 6.95, 3600);
  await expectHeads(["up", "up", "up"]);
});

test("the three look up at whoever is about to download the app", async ({ page, isMobile }) => {
  test.skip(isMobile, "there is no pointer that comes near");
  await open(page);
  await expect.poll(() => heads(page)).toEqual(["up", "up", "up"]);
  await page.getByRole("link", { name: plain(text.download) }).first().hover();
  await expect.poll(() => heads(page), { intervals: [50] }).toEqual(["up, looks", "up, looks", "up, looks"]);
  await expect.poll(() => heads(page)).toEqual(["up", "up", "up"]);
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

test("a prepared question is answered by all three, and the necks of those who write move and come to rest", async ({ page }) => {
  await open(page);
  const question = page.getByRole("button", { name: "Напиши тест" });
  await expect(question).toBeVisible();
  const says = () => page.locator(".stage [role=status]").textContent();
  /** Without the eyes, which may blink at any moment. */
  const necks = () =>
    page.locator(".necks path").evaluateAll((paths) => paths.map((path) => path.getAttribute("d")!.replace(/ZM.*/, "Z")).join());
  await page.waitForTimeout(2500);
  const still = await necks();
  await question.press("Enter");
  await expect.poll(necks, { message: "the necks move" }).not.toBe(still);
  await expect(question).toHaveCount(0);
  for (const words of ["Именно", "проходят."]) await expect.poll(says).toContain(words);
  await expect.poll(necks, { message: "the necks are still again" }).toBe(still);
  // The next question can be asked, and the keyboard is there already.
  await expect(page.getByRole("button", { name: "Что ещё сломается?" })).toBeFocused();
  await page.getByRole("button", { name: "Как лучше починить?" }).press("Enter");
  await expect.poll(says).toContain("Верны оба способа");
});

test("whoever scrolls back finds the first screen as it was", async ({ page }) => {
  await open(page);
  await page.waitForTimeout(3000);
  const before = await page.screenshot();
  for (const moment of [4.8, 6.95, 8.96, 11, 14]) await goTo(page, moment, 400);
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
  const { name, latin, repository, address } = product;
  const told: string[] = [];
  for (const path of files) {
    const words = await readFile(join(site, path), "utf8");
    if ([name, latin, repository, new URL(address).hostname].some((one) => words.includes(one))) told.push(path);
  }
  expect(told).toEqual(["src/product.ts"]);
  // The app may be called otherwise for a while, but not here.
  const own = /app: \{\s*name: "([^"]+)"/.exec(await readFile(join(site, "../web/src/text/ru.ts"), "utf8"))![1]!;
  for (const file of ["index.html", "404.html", "wide.js", "phone.js", "site.js"]) {
    const words = await readFile(join(site, "dist", file), "utf8");
    expect(words, file).not.toContain("%name%");
    if (own !== name && own !== latin) expect(words, file).not.toContain(own);
  }
  expect(await readFile(join(site, "dist/index.html"), "utf8")).toContain(`<title>${name}`);
});

test("an address where nothing is says so, shows who it was, and leads back", async ({ page }) => {
  const all = complaints(page);
  const answer = await page.goto("/some/where/else");
  expect(answer!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: plain(text.missing.title) })).toBeVisible();
  await expect(page.getByRole("img", { name: plain(text.missing.picture) })).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator(".culprit [fill='var(--smoke)']")).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  expect(await page.evaluate(() => [...document.fonts].some(({ status }) => status === "loaded"))).toBe(true);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);
  const back = page.getByRole("link", { name: plain(text.missing.back) });
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await back.click();
  await expect(heading(page, "answers")).toBeVisible();
  // The answer itself is a 404, and the browser says so. Nothing else has failed.
  expect(all.filter((one) => !/404/.test(one) || !/some\/where\/else|Failed to load/.test(one))).toEqual([]);
});

const once = () => test.skip(test.info().project.name !== "chrome", "the files are the same everywhere");
const built = (folder: string) => (file: string) => readFile(join(folder, file), "utf8");
const all = (html: string, pattern: RegExp) => [...html.matchAll(pattern)].map(([, found]) => found!);

test("the web host, messengers and search engines find what they need at the root of the address", async () => {
  once();
  const read = built(join(site, "dist"));
  const { address } = product;
  const page = await read("index.html");
  expect((await read("CNAME")).trim()).toBe(new URL(address).hostname);
  expect(page).toContain(`<link rel="canonical" href="${address}/">`);
  expect(page).toContain(`<meta property="og:url" content="${address}/">`);
  expect(page).toContain(`<meta property="og:image" content="${address}/picture.png">`);
  const picture = await readFile(join(site, "dist/picture.png"));
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(await read("robots.txt")).toContain(`Sitemap: ${address}/sitemap.xml`);
  expect(all(await read("sitemap.xml"), /<loc>([^<]+)</g)).toEqual(languages.map((_, place) => `${address}/${place ? "en/" : ""}`));
  expect(await read("404.html")).toContain('content="noindex"');
  // One language needs no word about the others.
  if (languages.length === 1) {
    expect(page).not.toContain("hreflang");
    expect(await readdir(join(site, "dist"))).not.toContain("en");
  }
});

test("one switch makes the English page as well, and both pages know each other", async ({ page }) => {
  once();
  const root = test.info().outputPath("other");
  const copy = join(root, "site");
  await mkdir(copy, { recursive: true });
  for (const part of ["build", "build.ts", "package.json", "scenes", "src"]) {
    await cp(join(site, part), join(copy, part), { recursive: true });
  }
  for (const part of ["packaging", "web"]) await symlink(join(site, "..", part), join(root, part));
  await symlink(join(site, "node_modules"), join(copy, "node_modules"));
  const switched = (await readFile(join(copy, "src/product.ts"), "utf8")).replace("english: false", "english: true");
  await writeFile(join(copy, "src/product.ts"), switched);
  await promisify(execFile)(process.execPath, ["build.ts"], { cwd: copy });

  const read = built(join(copy, "dist"));
  const pages = { ru: await read("index.html"), en: await read("en/index.html") };
  const { address, name, latin } = product;
  const links = [`ru ${address}/`, `en ${address}/en/`, `x-default ${address}/en/`];
  for (const [language, html] of Object.entries(pages)) {
    expect(html).toContain(`<html lang="${language}">`);
    const found = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)];
    expect(found.map(([, one, where]) => `${one} ${where}`)).toEqual(links);
  }
  expect(pages.ru).toContain(`<title>${name}`);
  expect(pages.en).toContain(`<title>${latin}`);
  expect(pages.en).toContain(`<link rel="canonical" href="${address}/en/">`);
  const missing = await read("404.html");
  for (const language of ["ru", "en"] as const) expect(missing).toContain(texts[language].missing.back.replace(/^На /, "На\u00a0"));
  expect(/<div lang="en">[^]*?<\/div>/.exec(missing)![0]).not.toMatch(/[а-яё]/i);
  // Around the window every word is English, and everything it needs is one folder up.
  const around = pages.en.replace(/<(template|style)\b[^]*?<\/\1>/g, "").replace(/lang="ru">[^<]+</g, "");
  expect(around).not.toMatch(/[а-яё]/i);
  const near = all(around, /(?:src|srcset|href)="([^":#]+)"/g);
  expect(near.length).toBeGreaterThan(15);
  expect(near.filter((one) => !one.startsWith("../"))).toEqual([]);
  for (const one of [...near, ...all(pages.en, /url\("([^"]+)"\)/g)]) {
    const file = join(copy, "dist/en", one);
    await expect(readFile(file.endsWith("/") ? join(file, "index.html") : file), one).resolves.toBeTruthy();
  }
  expect(all(await read("sitemap.xml"), /<loc>([^<]+)</g)).toEqual([`${address}/`, `${address}/en/`]);

  // It is the whole page, with the film, and it finds its scenes from there.
  const told = complaints(page);
  await open(page, pathToFileURL(join(copy, "dist/en/index.html")).href);
  await goTo(page, moments.above);
  await expect(page.getByRole("heading", { name: plain(texts.en.scenes.above.title) })).toBeInViewport({ ratio: 1 });
  for (const words of shows.above) await expectSeen(page, words);
  expect(told).toEqual([]);
});
