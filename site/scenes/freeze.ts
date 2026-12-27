import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { speak, word } from "../../web/tests/mock/language.ts";
import { both, drawAgain, faces, nameIn, openApp } from "./camera.ts";
import { installFreezer, type Kept } from "./in-page.ts";
import { compared } from "./pictures.ts";
import { type Moment, tell } from "./world.ts";
import { markAsTaken } from "../../scripts/seen.ts";

/**
 * Takes down the real page of the app, with a pretend Mac behind it, in every state that the site shows, and in each
 * language. What comes out is kept beside the sources (scenes/frozen), so that the site itself is built without a browser.
 *
 * Needs the built page: `pnpm build` in web/.
 */

const OUT = join(import.meta.dirname, "frozen");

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
  const view = { path: scene.path, ...sizes[size], phone: size === "phone", outside: scene.outside };
  const opened = await openApp(browser, view, (core) => {
    tell(core, scene.moment, scene.ahead);
    if (size === "wide") core.app = { atLogin: false };
    if (scene.short) core.state.settings.limitsFolded = true;
  });
  await scene.act?.(opened.page, size);
  await opened.page.mouse.move(0, 0);
  // The button that sends becomes the one that stops after 800 milliseconds, and only then all of it stays as it is (member-chip.tsx in the app).
  await opened.page.waitForTimeout(700);
  return opened;
}

for (const language of ["ru", "en"]) await rm(join(OUT, language), { recursive: true, force: true });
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
    const wish = { root: scene.root ?? "#root", parts: scene.parts ?? {}, name: appName, isFixed: true };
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
    const page = await drawAgain(browser, { width, height, html: html.replaceAll("%name%", appName), styles, type });
    const { again, share } = await compared(page, real);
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
markAsTaken("film");
