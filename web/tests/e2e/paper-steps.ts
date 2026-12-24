import type { Locator, Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { type Area, png } from "./pictures.ts";
import { expect } from "./setup.ts";
import { lanes } from "./steps.ts";

export const DESKTOP = "/Users/me/Desktop";
export const DECK = `${DESKTOP}/RU_AIK_Weekly_Design_12_24_2026_для_Антона.pdf`;
export const PROJECT = "/Users/me/Projects/gorynych";

/** A slide with nothing to read on it: every page has as many bars as its number, so one can be told from another. */
function slide(page: number, width: number, height: number): Buffer {
  const part = (x: number, y: number, wide: number, tall: number, color: Area["color"]): Area => ({
    at: [Math.round(x * width), Math.round(y * height), Math.max(1, Math.round(wide * width)), Math.max(1, Math.round(tall * height))],
    color,
  });
  const bars = Array.from({ length: Math.min(page, 14) }, (_, at) => part(0.06 + at * 0.063, 0.85 - 0.04 * (at + 1), 0.045, 0.04 * (at + 1), [123, 72, 168]));
  return png(width, height, [250, 248, 244], [part(0.06, 0.1, 0.5, 0.06, [40, 38, 36]), part(0.06, 0.2, 0.3, 0.025, [150, 145, 140]), ...bars]);
}

export const slides = (count: number): [number, number][] => Array.from({ length: count }, () => [960, 540]);

/** Puts a deck of 14 slides on the desk of the pretend Mac, and lets it draw. */
export function deck(core: MockCore, path = DECK, count = 14) {
  core.papers.draw = slide;
  core.papers.put(path, { kind: "pdf", pages: slides(count), size: 2_410_000 });
  return path;
}

/** Claude says it in the chat about Safari, and is done. */
export function says(core: MockCore, words: string, chatId = "safari") {
  const claude = core.actor(chatId);
  claude.say(words);
  claude.finish();
}

/** The name of a file between the words of an answer. */
export const nameIn = (page: Page, name: string): Locator => lanes(page, "Claude").last().getByRole("link", { name });

export const panel = (page: Page) => page.getByRole("complementary", { name: word("Открытый файл", "Open file") });
export const sheet = (page: Page) => page.getByRole("dialog");

/** Where a file is seen: beside the chat, or over everything. */
export const seenIn = (page: Page) => page.locator("aside, [role=dialog]").filter({ has: page.locator("[data-grip]") });

/** All pictures in sight are drawn. */
export const allDrawn = (where: Locator) =>
  expect
    .poll(() => where.getByRole("img").evaluateAll((all) => all.length > 0 && all.every((one) => !(one instanceof HTMLImageElement) || (one.complete && one.naturalWidth > 0))))
    .toBe(true);

export type Finger = [x: number, y: number];

/** Fingers on the screen, counted from the upper left corner of what they touch. No browser can be told of two of them. */
export const touch = (on: Locator, ...steps: Finger[][]) => move(on, 30, steps);
export const slowly = (on: Locator, ...steps: Finger[][]) => move(on, 90, steps);

async function move(on: Locator, pause: number, steps: Finger[][]) {
  await on.evaluate(async (element, { pause, steps }) => {
    const { left, top } = element.getBoundingClientRect();
    let last: { clientX: number; clientY: number }[] = [];
    const tell = (type: string, fingers: Finger[]) => {
      const touches = fingers.map(([x, y]) => ({ clientX: left + x, clientY: top + y }));
      const changedTouches = touches.length > 0 ? touches : last;
      last = touches;
      element.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches }));
    };
    const [first, ...others] = steps;
    tell("touchstart", first!);
    for (const fingers of others) {
      await new Promise((resolve) => setTimeout(resolve, pause));
      tell("touchmove", fingers);
    }
    tell("touchend", []);
  }, { pause, steps });
}
