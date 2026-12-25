import { join } from "node:path";
import type { Page } from "@playwright/test";
import { build } from "esbuild";

/** Helpers for those who want to see the page at a certain moment: the stills, the strip and the tests. */

const { outputFiles } = await build({
  entryPoints: [join(import.meta.dirname, "../src/time.ts")],
  bundle: true,
  format: "iife",
  globalName: "time",
  write: false,
});
const time = outputFiles[0]!.text;

/** Scrolls to a moment of the film (src/time.ts) and waits until everything has come to rest. */
export async function goTo(page: Page, moment: number, wait = 900) {
  // A busy browser tells the page later than it has scrolled.
  await page.evaluate(`new Promise((heard) => {
    ${time}
    const clock = new time.Clock();
    clock.measure([...document.querySelectorAll(".scene")]);
    const before = scrollY;
    addEventListener("scroll", heard, { once: true });
    scrollTo(0, clock.scrollTo(${moment}));
    if (scrollY === before) heard();
  }).then(() => {})`);
  await page.waitForTimeout(wait);
}

/** From now on the clock of a page only goes on when it is moved, so what happens in it by itself is the same every time. */
export async function stopClock(page: Page) {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(600_000);
}

/** Goes to a moment of the film with such a clock, and lets so many milliseconds pass there. */
export async function goByHand(page: Page, moment: number, pass = 700) {
  await goTo(page, moment, 60);
  await page.clock.runFor(pass);
}

/** Every scene at rest, with the picture that shows best what it is about. */
export const moments = { answers: 0, check: 2.93, asks: 4.75, phone: 6.7, terminal: 8.53, above: 10.97, limits: 12.05, yours: 14 };

/** The first answers have been written. */
export const written = (page: Page) =>
  page.waitForFunction(() => {
    const { face } = document.documentElement.dataset;
    const root = document.querySelector(`.screen[data-face=${face}]`)!.shadowRoot!;
    const words = [...root.querySelectorAll("[data-part=round]:first-child .w")];
    return words.length > 0 && words.every((word) => word.classList.contains("on"));
  });

/** The files with the later scenes are there. */
export const loaded = (page: Page) =>
  page.waitForFunction(() => {
    const isWide = document.documentElement.dataset.face === "wide";
    return document.querySelectorAll(".screen").length > (isWide ? 6 : 5);
  });
