import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, devices, type Page } from "@playwright/test";
import { MockCore } from "../../web/tests/mock/core.ts";
import { type Language, word } from "../../web/tests/mock/language.ts";
import type { Freezer, Kept } from "./in-page.ts";

/** Opens the real page of the app with a pretend Mac behind it, and draws again what was taken down there. */

const PORT = 5709;
export const APP = join(import.meta.dirname, "../../web");

/** What the app calls itself. For a while that may be another name than the one in src/product.ts. */
export const nameIn = async (language: Language) =>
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

export interface View {
  path: string;
  width: number;
  height: number;
  /** With a finger, as on an iPhone. */
  phone?: boolean;
  /** The page as a phone sees it from outside, not on the Mac. */
  outside?: boolean;
  light?: boolean;
}

/** `tell` fills the pretend Mac before the page is opened. */
export async function openApp(browser: Browser, view: View, tell: (core: MockCore) => void) {
  start = RealDate.now();
  const core = new MockCore();
  core.dist = join(APP, "dist");
  tell(core);
  await core.start(PORT);
  const { width, height, phone = false } = view;
  const context = await browser.newContext({
    viewport: { width, height },
    locale: word("ru-RU", "en-US"),
    colorScheme: view.light ? "light" : "dark",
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
  await context.addCookies([view.outside ? core.phoneCookie() : core.cookie]);
  // Nobody is asked for a real face here.
  await context.addInitScript(() => {
    CredentialsContainer.prototype.get = () => Promise.reject(new DOMException("", "NotAllowedError"));
  });
  if (view.outside) core.pass(70);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw new Error(`${view.path}: ${error.message}`);
  });
  await page.goto((view.outside ? core.phoneUrl : core.url) + view.path);
  // The slate of the companion has no heading, only a field.
  await page.getByRole("heading").or(page.getByRole("textbox")).first().waitFor();
  await page.waitForTimeout(400);
  return { page, core };
}

declare global {
  interface Window {
    freezer: Freezer;
  }
}

/** The rules that one or the other of two scenes needs. */
export const both = (one: Kept, other: Kept): Kept => {
  const all: Kept = { ...one };
  for (const [id, places] of Object.entries(other)) {
    all[Number(id)] = [...new Set([...(all[Number(id)] ?? []), ...places])].sort((a, b) => a - b);
  }
  return all;
};

/** The type of the app, for the page that draws a frozen scene again. */
export async function faces(): Promise<string> {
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

export interface Again {
  width: number;
  height: number;
  html: string;
  styles: string;
  /** What the page around it adds, and what the element that holds it says about itself. */
  type: string;
  around?: string;
  attributes?: string;
}

/** Draws a frozen scene without the app around it. */
export async function drawAgain(browser: Browser, { width, height, html, styles, type, around = "", attributes = "" }: Again): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  await page.setContent(`<style>
    ${type}
    body { margin: 0; background: #17171a }
    #host { width: ${width}px; height: ${height}px; contain: strict; color-scheme: dark }
    #host { --app-height: ${height}px; --spacing-app: ${height}px }
    ${around}
  </style><div id="host" ${attributes}></div>`);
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
    [html, styles] as const,
  );
  return page;
}
