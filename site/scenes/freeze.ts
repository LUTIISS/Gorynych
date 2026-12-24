import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, chromium, devices, type Page } from "@playwright/test";
import { MockCore } from "../../web/tests/mock/core.ts";
import { type Language, speak, word } from "../../web/tests/mock/language.ts";
import { type Freezer, installFreezer, type Kept } from "./in-page.ts";
import { difference } from "./pictures.ts";
import { type Moment, tell } from "./world.ts";

/**
 * Takes down the real page of the app, with a pretend Mac behind it, in every state that the site shows, and in each
 * language. What comes out is kept beside the sources (scenes/frozen), so that the site itself is built without a browser.
 *
 * Needs the built page: `pnpm build` in web/.
 */

const PORT = 5709;
const OUT = join(import.meta.dirname, "frozen");
const APP = join(import.meta.dirname, "../../web");

/** What the app calls itself. For a while that may be another name than the one in src/product.ts. */
const nameIn = async (language: Language) =>
  /app: \{\s*name: "([^"]+)"/.exec(await readFile(join(APP, `src/text/${language}.ts`), "utf8"))![1]!;

// Every scene is taken at the same moment, or each run would change the times of day in it.
let start = Date.now();
const moment = new Date(2026, 11, 24, 14, 39).getTime();
const RealDate = Date;
const SameDate = class extends RealDate {
  constructor(...given: [] | [number | string]) {
    super(...((given.length > 0 ? given : [Date.now()]) as [number]));
  }
  static now = () => moment + RealDate.now() - start;
} as DateConstructor;
globalThis.Date = SameDate;

type Size = "wide" | "phone";

const sizes = {
  wide: { width: 1060, height: 700 },
  phone: { width: 390, height: 720 },
} satisfies Record<Size, { width: number; height: number }>;

interface Scene {
  name: string;
  path: string;
  moment: Moment;
  /** The overview knows already what has just happened. */
  ahead?: boolean;
  only?: Size;
  /** The page as a phone sees it from outside, not on the Mac. */
  outside?: boolean;
  /** The limits in the list are folded up, so that more chats have room. */
  short?: boolean;
  root?: string;
  parts?: Record<string, string>;
  act?(page: Page, size: Size): Promise<void>;
}

const chat = {
  thread: ".scroller.unanchored > div:nth-child(2)",
  round: ".scroller.unanchored > div:nth-child(2) > *",
  lane: ".lanes article > div:last-child",
  composer: "main > div > div:last-child",
};

const above = {
  page: "main .scroller > *",
  digest: "main section:not(section section)",
};

/** The scenes of a chat are seen with the narrow list. */
const fold = async (page: Page, size: Size) => {
  if (size === "wide") await page.getByRole("button", { name: word("Свернуть панель", "Collapse the sidebar") }).click();
};

/** In the language that is spoken now. */
const scenes = (): Scene[] => [
  {
    name: "chat",
    path: "/chat/cart",
    moment: "asked",
    act: fold,
    parts: { ...chat, ready: `[role=group][aria-label='${word("Что сказать дальше", "What to say next")}']` },
  },
  {
    name: "busy",
    path: "/chat/cart",
    moment: "begun",
    act: fold,
    parts: { ...chat, now: ".lanes article > div:last-child > p" },
  },
  {
    name: "story",
    path: "/chat/cart",
    moment: "waits",
    parts: { ...chat, ask: "[data-open-ask]" },
    async act(page, size) {
      await fold(page, size);
      await page.getByRole("button", { name: word("Выполнил 4 действия", "4 actions done") }).last().click();
      await page.getByRole("button", { name: word("Вниз", "To the end") }).click();
    },
  },
  {
    name: "sent",
    path: "/chat/cart",
    moment: "allowed",
    parts: chat,
    async act(page, size) {
      await fold(page, size);
      await page.getByRole("button", { name: word("Выполнил 5 действий", "5 actions done") }).last().click();
    },
  },
  { name: "face", path: "/chat/cart", moment: "waits", only: "phone", outside: true, root: "[role=dialog]" },
  {
    name: "sessions",
    path: "/sessions",
    moment: "handed",
    only: "phone",
    parts: { row: "main section:first-child li:first-child [data-session]" },
  },
  {
    name: "who",
    path: "/sessions",
    moment: "handed",
    only: "phone",
    root: "[data-state=open]:has(> [role=dialog])",
    parts: { sheet: "[role=dialog]", go: "[role=dialog] button.bg-primary" },
    async act(page) {
      await page.getByRole("main").locator("[data-session]").first().getByRole("button").first().click();
      // Claude has begun it, somebody else goes on.
      await page.getByRole("checkbox", { name: word("Claude Основная", "Claude Main") }).uncheck();
      await page.getByRole("checkbox", { name: word("Codex Основная", "Codex Main") }).check();
      // The veil lets the list through, which is a picture of its own.
      await page.evaluate(() => document.getElementById("root")!.style.setProperty("visibility", "hidden"));
    },
  },
  { name: "handed", path: "/chat/export", moment: "handed", only: "phone", parts: { lane: chat.lane } },
  { name: "overview", path: "/project/shop", moment: "allowed", short: true, parts: above },
  { name: "overview-after", path: "/project/shop", moment: "allowed", ahead: true, short: true, parts: above },
  { name: "board", path: "/board", moment: "allowed", act: fold },
  { name: "limits", path: "/accounts", moment: "allowed", act: fold, parts: { page: above.page } },
];

async function open(browser: Browser, scene: Scene, size: Size) {
  start = RealDate.now();
  const core = new MockCore();
  core.dist = join(APP, "dist");
  tell(core, scene.moment, scene.ahead);
  if (size === "wide") core.app = { atLogin: false };
  if (scene.short) core.state.settings.limitsFolded = true;
  await core.start(PORT);
  const phone = size === "phone";
  const context = await browser.newContext({
    viewport: sizes[size],
    locale: word("ru-RU", "en-US"),
    colorScheme: "dark",
    deviceScaleFactor: 2,
    hasTouch: phone,
    isMobile: phone,
    // On an iPhone the page speaks of the face.
    userAgent: phone ? devices["iPhone 15"].userAgent : undefined,
  });
  // The browser reckons from the clock of this process to the one it is given, so here that has to be the real one.
  globalThis.Date = RealDate;
  await context.clock.install({ time: moment });
  globalThis.Date = SameDate;
  await context.addCookies([scene.outside ? core.phoneCookie() : core.cookie]);
  // Nobody is asked for a real face here.
  await context.addInitScript(() => {
    CredentialsContainer.prototype.get = () => Promise.reject(new DOMException("", "NotAllowedError"));
  });
  if (scene.outside) core.pass(70);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw new Error(`${size} ${scene.name}: ${error.message}`);
  });
  await page.goto((scene.outside ? core.phoneUrl : core.url) + scene.path);
  await page.getByRole("heading").first().waitFor();
  await page.waitForTimeout(400);
  await scene.act?.(page, size);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  return { page, core };
}

declare global {
  interface Window {
    freezer: Freezer;
  }
}

const both = (one: Kept, other: Kept): Kept => {
  const all: Kept = { ...one };
  for (const [id, places] of Object.entries(other)) {
    all[Number(id)] = [...new Set([...(all[Number(id)] ?? []), ...places])].sort((a, b) => a - b);
  }
  return all;
};

/** The type of the app, for the page that draws a frozen scene again. */
async function faces(): Promise<string> {
  const ranges = { latin: "U+0000-00FF,U+2000-206F", cyrillic: "U+0301,U+0400-045F,U+0490-0491,U+2116" };
  const all: string[] = [];
  for (const [family, folder] of [["Geist Variable", "geist"], ["Geist Mono Variable", "geist-mono"]]) {
    for (const [script, range] of Object.entries(ranges)) {
      const path = `../node_modules/@fontsource-variable/${folder}/files/${folder}-${script}-wght-normal.woff2`;
      const data = (await readFile(join(import.meta.dirname, path))).toString("base64");
      const source = `src:url(data:font/woff2;base64,${data})`;
      all.push(`@font-face{font-family:"${family}";${source};font-weight:100 900;unicode-range:${range}}`);
    }
  }
  return all.join("");
}

await rm(OUT, { recursive: true, force: true });
const type = await faces();
const browser = await chromium.launch({ channel: "chrome" });
let isTrue = true;
for (const [language, size] of [["ru", "wide"], ["ru", "phone"], ["en", "wide"], ["en", "phone"]] as const) {
  speak(language);
  const appName = await nameIn(language);
  const out = join(OUT, language);
  await mkdir(out, { recursive: true });
  let kept: Kept = {};
  let styles = "";
  const taken: { name: string; html: string; real: Buffer }[] = [];
  for (const scene of scenes().filter(({ only }) => !only || only === size)) {
    const { page, core } = await open(browser, scene, size);
    // As text: whatever builds the scripts puts names of its own into them, and the page does not know those.
    await page.evaluate(`(${installFreezer.toString()})()`);
    const real = await page.screenshot({ animations: "disabled" });
    const wish = { root: scene.root ?? "#root", parts: scene.parts ?? {}, name: appName };
    const one = await page.evaluate((wish) => window.freezer.take(wish), wish);
    kept = both(kept, one.kept);
    styles = await page.evaluate((kept) => window.freezer.styles(kept), kept);
    taken.push({ name: scene.name, html: one.html, real });
    await page.context().close();
    await core.stop();
  }
  await writeFile(join(out, `${size}.css`), styles);
  console.log(`${language} ${size} styles ${Math.round(styles.length / 1024)} kB`);

  // Drawn again without the app around it, it has to look the same.
  const { width, height } = sizes[size];
  for (const { name, html, real } of taken) {
    await writeFile(join(out, `${size}-${name}.html`), html);
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
    await page.setContent(`<style>
      ${type}
      body { margin: 0; background: #17171a }
      #host { width: ${width}px; height: ${height}px; contain: strict; color-scheme: dark }
      #host { --app-height: ${height}px; --spacing-app: ${height}px }
    </style><div id="host"></div>`);
    await page.evaluate(
      async ([html, css]) => {
        const host = document.getElementById("host")!;
        const root = host.attachShadow({ mode: "open" });
        root.innerHTML = `<style>${css}</style><div class="body" style="position:absolute;inset:0">${html}</div>`;
        // With another type the text may be shorter, and then nothing can be scrolled as far. Measuring makes it ask for its own.
        host.getBoundingClientRect();
        await document.fonts.ready;
        for (const one of root.querySelectorAll<HTMLElement>("[data-scroll]")) {
          [one.scrollLeft, one.scrollTop] = one.dataset.scroll!.split(" ").map(Number) as [number, number];
        }
      },
      [html.replaceAll("%name%", appName), styles] as const,
    );
    const again = await page.screenshot({ animations: "disabled" });
    const share = await difference(page, real, again);
    if (share > 0.002) {
      isTrue = false;
      const shots = join(import.meta.dirname, "../shots");
      await mkdir(shots, { recursive: true });
      await writeFile(join(shots, `${language}-${size}-${name}-real.png`), real);
      await writeFile(join(shots, `${language}-${size}-${name}-frozen.png`), again);
    }
    console.log(`${language} ${size} ${name} ${Math.round(html.length / 1024)} kB, ${(share * 100).toFixed(2)} % differs`);
    await page.close();
  }
}
await browser.close();
if (!isTrue) {
  console.error("A frozen scene does not look like the page. The pictures are in shots/.");
  process.exit(1);
}
