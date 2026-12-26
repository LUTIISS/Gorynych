import { setTimeout as pause } from "node:timers/promises";
import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect, SLOWER, test } from "./setup.ts";

export interface Place {
  name: string;
  path: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
  /** Only this part is looked at. What is behind an open menu cannot be reached, and axe does not know it. */
  part?: string;
}

/** Whatever is not there after that does not come any more. Without a limit a press waits as long as the whole test may take. */
const PATIENCE = 10_000 * SLOWER;
/** A place that takes longer is named, or one sees only that the whole walk does. */
const LONG = 5000;
/** Only the places with such names: `WALK="line|draft" playwright test layout.spec.ts`. The others still leave on the Mac what they leave. */
const ONLY = process.env.WALK ? new RegExp(process.env.WALK) : undefined;

/** WebKit gives a page up now and then, while the one before it is still busy with its own requests. */
const go = (page: Page, address: string) => page.goto(address).catch(() => page.goto(address));

/** What slides in is on its way for a moment. What never ends, like a companion that breathes, is not waited for. */
const stands = (page: Page) =>
  page.evaluate(async () => {
    const ends = document.getAnimations().filter(({ effect }) => effect?.getComputedTiming().endTime !== Infinity);
    const late = new Promise((resolve) => setTimeout(resolve, 1000));
    await Promise.race([Promise.allSettled(ends.map(({ finished }) => finished)), late]);
  });

/**
 * The walk goes in pieces, each with a page of its own: WebKit keeps a hundred megabytes of every page that it has shown, and in one go all
 * of them took an hour on the machines of GitHub. Whatever the places before a piece bring to the Mac is there all the same.
 */
export const PIECES = [1, 2, 3, 4, 5, 6] as const;
export type Piece = (typeof PIECES)[number];

/** For the name of a test. */
export const ofAll = (piece: Piece) => `(${piece} of ${PIECES.length})`;

/** The places of a piece, one after another with one Mac. `look`: what is wrong there. */
export async function walkThrough(page: Page, core: MockCore, places: readonly Place[], piece: Piece, look: (place: Place) => Promise<void>) {
  const isHere = (index: number) => Math.floor((index * PIECES.length) / places.length) === piece - 1;
  page.setDefaultTimeout(PATIENCE);
  // What was typed in one place would come back in the next one, from the Mac or out of the history of the tab. So the Mac forgets it,
  // and the way leads over a picture: that is a step of its own in the history, and unlike an empty page it may have a microphone.
  core.unsent.forgets = true;
  for (const [index, place] of places.entries()) {
    if (!isHere(index) || (ONLY && !ONLY.test(place.name))) {
      place.before?.(core);
      // Some of it comes a moment later, as from a real program.
      await pause(20);
      continue;
    }
    const since = Date.now();
    await test.step(place.name, async () => {
      await go(page, `${core.url}/icons/icon-192.png`);
      core.state.begun = [];
      place.before?.(core);
      await go(page, core.url + place.path);
      await expect(page.getByRole("status", { name: word("Загружаю", "Loading") })).toHaveCount(0);
      await place.act?.(page, core);
      await stands(page);
      await look(place);
    });
    const took = Date.now() - since;
    if (took > LONG) console.log(`${place.name}: ${(took / 1000).toFixed(1)} s`);
  }
}
