import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { companions, deeds, heroes, looks, moods, news, sounds } from "../src/looks.ts";
import { folderOf } from "../src/page.ts";
import { type Language, languages, texts } from "../src/text.ts";
import { complaints, expectSeen, reached } from "./steps.ts";

// What comes after the film: the window in every theme, what is new, and what is still in the oven.

const text = texts.ru;
const plain = (words: string) => new RegExp(words.replace(/[.?*+()«»]/g, ".").replace(/\s/g, "\\s+"));
const wardrobe = (page: Page) => page.getByRole("group", { name: text.looks.group });
const theme = (page: Page, look: (typeof looks)[number]) => wardrobe(page).getByRole("button", { name: plain(text.looks.themes[look]) });
const hour = (page: Page, name: "day" | "night") => page.getByRole("group", { name: text.looks.time }).getByRole("button", { name: text.looks[name] });
const mood = (page: Page, name: (typeof moods)[number]) => page.getByRole("group", { name: text.looks.companion }).getByRole("button", { name: text.looks.moods[name] });

/** Opens the page and goes where the windows after the film are. */
async function come(page: Page, address = "/") {
  await page.goto(address);
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator("#looks .room")).toBeAttached();
  await expect(page.locator(".wardrobe")).toBeVisible();
}
const ground = (page: Page, of = "html") => page.locator(of).first().evaluate((one) => getComputedStyle(one).backgroundColor);
const inRoom = (page: Page, where: string, selector: string) =>
  page.locator(`${where} .room`).evaluate((host, selector) => {
    const found = host.shadowRoot!.querySelector(selector)!;
    const { backgroundColor, color, backgroundImage } = getComputedStyle(found);
    return { backgroundColor, color, backgroundImage, words: found.textContent!.replace(/\s+/g, " ") };
  }, selector);
/** Every press here changes the page in one step, not in a moving picture. */
const still = (page: Page) => page.emulateMedia({ reducedMotion: "reduce" });

test("the windows after the film come when somebody is near them, and until then a picture stands there", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.goto("/");
  await expect(page.locator(".screen").first()).toBeAttached();
  await page.waitForTimeout(600);
  expect(asked.filter((path) => /rooms-|drawings/.test(path))).toEqual([]);
  await expect(page.getByRole("img", { name: plain(text.looks.picture) })).toBeAttached();
  // Nothing that needs the script can be pressed before it is there.
  await expect(page.locator(".wardrobe")).toBeHidden();
  await page.locator("#looks").scrollIntoViewIfNeeded();
  await expect(page.locator("#looks .room")).toBeAttached();
  await expect(page.locator(".wardrobe")).toBeVisible();
  await expect(page.locator(".before")).toHaveCount(0);
  expect(asked.filter((path) => path.endsWith(".js") && path.includes("rooms"))).toHaveLength(1);
});

test("whoever lands in the middle of the page, by a link or with a step back, finds the windows there", async ({ page }) => {
  await page.goto("/");
  await page.waitForTimeout(300);
  // Not one step on the way: nobody has been near the first of them.
  await page.evaluate(() => scrollTo({ top: document.querySelector("#news")!.getBoundingClientRect().top + scrollY, behavior: "instant" }));
  await expect(page.locator("[data-news=desk] .room")).toBeAttached();
});

/** What Chrome says about something that has moved without anybody asking for it. */
interface Jump extends PerformanceEntry {
  value: number;
  sources: { node: Node | null; previousRect: DOMRect; currentRect: DOMRect }[];
}

test("nothing jumps when the windows come late, while somebody is already there", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chrome tells what has jumped");
  let come = () => {};
  let late = Promise.resolve();
  await page.route("**/rooms-*.js", async (route) => {
    await late;
    await route.fallback();
  });
  for (const [width, height] of [[1440, 810], [834, 1112], [390, 664], [734, 343]] as const) {
    late = new Promise((resolve) => (come = resolve));
    // A page that is open would begin anew at the other size, just when it is to be left.
    await page.goto("about:blank");
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.waitForTimeout(1200);
    await page.locator("#looks").evaluate((one) => one.scrollIntoView());
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const told: string[] = [];
      Object.assign(window, { told });
      const box = ({ x, y, width, height }: DOMRect) => [x, y, width, height].map(Math.round).join(" ");
      new PerformanceObserver((list) => {
        for (const { value, sources } of list.getEntries() as Jump[]) {
          if (value < 0.005) continue;
          const what = sources.map(({ node, previousRect, currentRect }) => {
            const one = node instanceof Element ? node : node?.parentElement;
            return `${one?.tagName.toLowerCase()}.${one?.getAttribute("class")} from ${box(previousRect)} to ${box(currentRect)}`;
          });
          told.push(`${value.toFixed(3)}: ${what.join(", ")}`);
        }
      }).observe({ type: "layout-shift" });
    });
    await expect(page.locator(".wardrobe")).toBeHidden();
    /** Whoever has landed further down, by a link into an answer, would lose the place where they read. */
    const high = () => page.evaluate(() => document.documentElement.scrollHeight);
    const before = await high();
    come();
    await expect(page.locator(".wardrobe")).toBeVisible();
    await expect(page.locator(".room")).toHaveCount(1 + news.length);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { told: string[] }).told), `${width}x${height}`).toEqual([]);
    expect(await high(), `${width}x${height}, all of the page`).toBe(before);
  }
});

test("a theme changes the window and the whole page with it, and the first one gives the page back as it was", async ({ page }) => {
  await still(page);
  await come(page);
  const before = await ground(page);
  expect(await page.locator("html").getAttribute("data-wears")).toBeNull();
  const seen = new Set<string>();
  // The window comes in another theme than the page, and the one of the page can be pressed as well.
  await theme(page, "graphite").click();
  await expect(page.locator("[data-says=who]")).toHaveText(text.looks.heroes[companions.graphite]);
  for (const look of looks.slice(1)) {
    await theme(page, look).click();
    await expect(theme(page, look)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".swatch[aria-pressed=true]")).toHaveCount(1);
    seen.add(await ground(page));
    // The windows of the film above it are dressed as well.
    const [film, room] = [await ground(page, "#looks .pane"), await inRoom(page, "#looks", ".body")];
    expect(room.backgroundColor).toBe(film);
  }
  expect(seen.size, "each of them has a ground of its own").toBe(looks.length - 1);
  expect(seen.has(before)).toBe(false);
  await theme(page, "graphite").click();
  expect(await ground(page)).toBe(before);
  await expect(page.locator("html")).not.toHaveAttribute("data-wears");
});

test("by day the page is light, and the browser is told so", async ({ page }) => {
  await still(page);
  await come(page);
  const light = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
  const bar = () => page.locator("meta[name=theme-color]").getAttribute("content");
  const dark = await bar();
  await hour(page, "day").click();
  expect(await light()).toBe("light");
  expect(await bar()).not.toBe(dark);
  expect(await bar()).toBe(await ground(page));
  // Whoever has only pressed the hour has seen the New Year in the window, and gets that one.
  await expect(theme(page, "newyear")).toHaveAttribute("aria-pressed", "true");
  await hour(page, "night").click();
  expect(await light()).toBe("dark");
});

test("a press spreads the theme from where it was, and whoever wants no motion gets it at once", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the others may not know how to do that yet, and then it comes at once as well");
  await come(page);
  await theme(page, "stove").click();
  await expect(page.locator("html")).toHaveClass(/wearing/);
  await expect(page.locator("html")).not.toHaveClass(/wearing/);
  await still(page);
  await page.reload();
  await come(page);
  await theme(page, "lake").click();
  await expect(page.locator("html")).not.toHaveClass(/wearing/);
  await expect(page.locator("html")).toHaveAttribute("data-wears", "lake");
});

test("the chat in the window is as the companion shows it, and every theme has a companion of its own", async ({ page }) => {
  await still(page);
  await come(page);
  const says: Record<(typeof moods)[number], string> = {
    works: "Складываю обе корзины",
    needed: "Claude просит разрешения",
    done: "Выложено",
    spent: "Лимит кончился",
    sleeps: "Выложено",
  };
  const pose = () =>
    page.locator("#looks .room").evaluate((host) => host.shadowRoot!.querySelector("[data-part=companion] svg")!.getAttribute("data-pose"));
  for (const name of moods) {
    await mood(page, name).click();
    await expect(mood(page, name)).toHaveAttribute("aria-pressed", "true");
    expect((await inRoom(page, "#looks", "[data-part=talk]")).words).toContain(says[name]);
    expect(await pose()).toBe(name);
  }
  const drawn = new Set<string>();
  for (const look of looks) {
    await theme(page, look).click();
    await expect(page.locator("[data-says=who]")).toHaveText(text.looks.heroes[companions[look]]);
    drawn.add(await page.locator("[data-mood=works] .figure").innerHTML());
  }
  expect(drawn.size).toBe(new Set(Object.values(companions)).size);
});

test("everybody in the wardrobe comes in turn, does what the others do, and the theme stays", async ({ page }) => {
  await still(page);
  await come(page);
  await theme(page, "lake").click();
  await mood(page, "spent").click();
  const name = page.locator("[data-says=who]");
  const next = page.getByRole("button", { name: text.looks.next });
  const [met, drawn] = [new Set<string>(), new Set<string>()];
  for (const _ of heroes) {
    met.add((await name.textContent())!);
    drawn.add(await page.locator("#looks .room").evaluate((host) => host.shadowRoot!.querySelector("[data-part=companion] svg[data-pose=spent]")!.outerHTML));
    await next.click();
  }
  expect([...met].sort()).toEqual(Object.values(text.looks.heroes).sort());
  expect(drawn.size).toBe(heroes.length);
  // All of them were there, and it begins again.
  await expect(name).toHaveText(text.looks.heroes[companions.lake]);
  await expect(page.locator("html")).toHaveAttribute("data-wears", "lake");
});

test("the yes that Claude waits for in the window can really be given, also with the keyboard", async ({ page, isMobile }) => {
  await still(page);
  await come(page);
  const allow = page.locator("#looks").getByRole("button", { name: "Разрешить", exact: true });
  await expect(allow).toHaveCount(0);
  await mood(page, "needed").click();
  await allow.click();
  await expect(mood(page, "done")).toHaveAttribute("aria-pressed", "true");
  expect((await inRoom(page, "#looks", "[data-part=talk]")).words).toContain("Выложено");
  await expect(allow).toHaveCount(0);
  if (isMobile) return;
  await mood(page, "needed").focus();
  await page.keyboard.press("Enter");
  for (let press = 0; press < 3; press += 1) await page.keyboard.press("Shift+Tab");
  await expect(allow).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(mood(page, "done")).toBeFocused();
});

test("what is new is read on the page and seen in a window: one for all where there is room, one for each on a phone", async ({ page, isMobile }) => {
  await still(page);
  await come(page);
  await page.locator("#news").scrollIntoViewIfNeeded();
  const item = (name: (typeof news)[number]) => page.locator(`[data-news=${name}]`);
  const shows = { servers: "Контейнеры: shop", things: "За дела", desk: "Claude просит разрешения", back: "Вернуть 3 файла и отправить", macs: "Mac mini" };
  for (const name of news) {
    const [title, more] = text.news.items[name] as [string, string];
    await expect(item(name)).toContainText(plain(more));
    await item(name).getByRole("heading", { name: title }).scrollIntoViewIfNeeded();
    // Only the companion can be answered in his window (desk.spec.ts).
    if (isMobile) await expect(item(name).locator(".piece").getByRole("button")).toHaveCount(0);
    else {
      await item(name).getByRole("button", { name: title }).click();
      await expect(page.locator(".fresh .pane").filter({ visible: true })).toHaveCount(1);
      await expect(page.locator(".piece p").filter({ visible: true })).toHaveText([plain(more)]);
    }
    await expect(item(name).locator(".pane")).toBeVisible();
    const words = await item(name).locator(".room").evaluate((host) => host.shadowRoot!.querySelector(".body")!.textContent!);
    expect(words).toContain(shows[name]);
  }
  await expect(page.getByRole("link", { name: text.news.all })).toHaveAttribute("href", /\/releases$/);
});

test("the keyboard reaches everything that can be pressed there, and in the windows only the companion", async ({ page, browserName, isMobile }) => {
  test.skip(browserName === "webkit" || isMobile, "Safari goes to buttons only when the person has asked for it");
  await still(page);
  await come(page);
  await theme(page, "graphite").focus();
  const way: string[] = [];
  const onTheDesk = [text.desk.allow, text.desk.deny, text.desk.close, text.desk.he];
  for (let press = 0; press < 14 + deeds.length + news.length + onTheDesk.length; press += 1) {
    way.push(await reached(page));
    await page.keyboard.press("Tab");
  }
  const { looks: words } = text;
  expect(way).toEqual([
    ...looks.map((look) => words.themes[look]),
    words.day,
    words.night,
    words.next,
    ...moods.map((name) => words.moods[name]),
    ...deeds.map((name) => text.deeds.names[name]),
    ...news.flatMap((name) => [(text.news.items[name] as [string, string])[0], ...(name === "desk" ? onTheDesk : [])]),
  ]);
  await theme(page, "village").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-wears", "village");
});

for (const language of languages) {
  test(`nobody is kept out: everything can be read in every theme, by day and by night: ${language}`, async ({ page }, info) => {
    test.skip(info.project.name !== "chrome", "the colours are the same everywhere");
    test.setTimeout(150_000);
    await still(page);
    await page.goto(`/${folderOf(language as Language)}`);
    await page.locator("#looks").scrollIntoViewIfNeeded();
    await expect(page.locator(".wardrobe")).toBeVisible();
    for (const time of ["night", "day"]) {
      await page.locator(`[data-hour=${time}]`).click();
      for (const look of looks) {
        await page.locator(`[data-look=${look}]`).click();
        const { violations } = await new AxeBuilder({ page }).include("main").include("footer").analyze();
        expect(violations.map(({ id, nodes }) => `${look} by ${time}: ${id} ${nodes.map(({ html }) => html.slice(0, 90)).join()}`)).toEqual([]);
      }
    }
  });
}

test("nothing goes past the edge there, from the narrowest phone to a wide screen, in both languages", async ({ browser }, info) => {
  test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
  test.setTimeout(150_000);
  for (const language of languages) {
    for (const [width, height] of [[320, 568], [390, 844], [667, 375], [834, 1112], [1000, 700], [1112, 834], [1200, 800], [1440, 900], [1920, 1080]] as const) {
      const page = await browser.newPage({ viewport: { width, height }, locale: language, reducedMotion: "reduce" });
      const all = complaints(page);
      await page.goto(`${info.project.use.baseURL}/${folderOf(language)}`);
      await page.locator("#looks").scrollIntoViewIfNeeded();
      await expect(page.locator(".wardrobe")).toBeVisible();
      // Nobody takes as much room as the one with three heads.
      await page.locator("[data-look=graphite]").click();
      await page.locator("#oven").scrollIntoViewIfNeeded();
      const found = await page.evaluate(() => {
        const edge = document.documentElement.clientWidth;
        const lists = [...document.querySelectorAll(".room-part :is(h2, h3, p, button, li b, a)")].filter((one) => !one.closest(".fresh") || edge >= 1000);
        const out = lists.filter((one) => {
          const { left, right, width } = one.getBoundingClientRect();
          return width > 0 && (left < 15 || right > edge - 15);
        });
        const [clothes, hours] = [".swatch:last-child", ".hours"].map((one) => document.querySelector(one)!.getBoundingClientRect()) as [DOMRect, DOMRect];
        return {
          over: document.documentElement.scrollWidth - edge,
          out: out.map((one) => one.textContent!.trim().slice(0, 40)),
          isOnTop: clothes.right > hours.left && clothes.bottom > hours.top,
        };
      });
      expect(found, `${language} at ${width}x${height}`).toEqual({ over: 0, out: [], isOnTop: false });
      // The drawing of a theme lies beside the field, wherever a whole window is shown.
      const drawing = await page.locator("#looks .room").evaluate((host) => host.shadowRoot!.querySelector(".theme-shore")!.getClientRects().length);
      expect(drawing, `${language} at ${width}x${height}`).toBe(1);
      expect(all).toEqual([]);
      await page.close();
    }
  }
});

test("everything that can be pressed there is large enough for a finger", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await come(page);
  const small = await page.locator(":is(.wardrobe, .moods, .piece) button, .all").evaluateAll((all) =>
    all.flatMap((one) => {
      const { width, height } = one.getBoundingClientRect();
      return width < 44 || height < 44 ? [`${one.textContent!.trim()} ${Math.round(width)}x${Math.round(height)}`] : [];
    }),
  );
  expect(small).toEqual([]);
});

test("without scripts the rooms still say everything, with a picture, and offer nothing that does not work", async ({ browser, baseURL }, info) => {
  const { viewport, isMobile, userAgent, deviceScaleFactor } = info.project.use;
  const page = await browser.newPage({ viewport, isMobile, userAgent, deviceScaleFactor, javaScriptEnabled: false });
  await page.goto(baseURL!);
  const picture = page.getByRole("img", { name: plain(text.looks.picture) });
  await picture.scrollIntoViewIfNeeded();
  await expect.poll(() => picture.evaluate((one: HTMLImageElement) => one.naturalWidth)).toBeGreaterThan(700);
  await expect(page.getByRole("button")).toHaveCount(0);
  for (const [title] of Object.values(text.news.items)) await expect(page.getByRole("heading", { name: title })).toBeVisible();
  for (const [title, more] of [...text.oven.betaItems, ...text.oven.soonItems]) await expect(page.getByRole("listitem").filter({ hasText: title })).toContainText(plain(more!));
  await page.close();
});

test("whoever turns a tablet gets the windows for that side, and keeps the theme", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has the same side both ways");
  await still(page);
  await page.setViewportSize({ width: 834, height: 1112 });
  await come(page);
  await theme(page, "lake").click();
  const titles = page.locator(".fresh h3").getByRole("button");
  await expect(titles).toHaveCount(0);
  const wide = () => page.locator("[data-news=back] .room").evaluate((host) => (host as HTMLElement).style.width);
  expect(await wide()).toBe("390px");
  await page.setViewportSize({ width: 1112, height: 834 });
  await expect(titles).toHaveCount(news.length);
  // Now it stands on the desktop of a Mac, which is as wide as its frame, or a little smaller than that.
  await expect.poll(wide).toMatch(/^8\d\d(\.\d+)?px$/);
  await expect(page.locator("html")).toHaveAttribute("data-wears", "lake");
  await expect(page.locator("#looks .room")).toHaveCount(1);
});

test("whoever goes back up finds the film dressed as well", async ({ page }) => {
  await still(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await come(page);
  await theme(page, "stove").click();
  await page.evaluate(() => scrollTo(0, 0));
  await expectSeen(page, "Claude");
  const film = await page.locator(".screen").first().evaluate((host) => getComputedStyle(host.shadowRoot!.querySelector(".body")!).backgroundColor);
  expect(film).toBe(await ground(page, "#looks .pane"));
});

test("the sounds of the app can be heard here, one at a time, and none of them is loaded before that", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  // Nobody at this machine hears anything of it.
  await page.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    HTMLMediaElement.prototype.play = async function () {
      heard.push(new URL(this.src).pathname);
    };
    HTMLMediaElement.prototype.pause = () => void heard.push("quiet");
  });
  await page.goto("/");
  const tunes = page.getByRole("group", { name: text.tea.listen });
  await tunes.scrollIntoViewIfNeeded();
  expect(asked.filter((path) => path.includes("sounds"))).toEqual([]);
  for (const name of sounds) await tunes.getByRole("button", { name: text.tea.tunes[name] }).click();
  expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual(["/sounds/strum.wav", "quiet", "/sounds/bell.wav", "quiet", "/sounds/pot.wav"]);
});
