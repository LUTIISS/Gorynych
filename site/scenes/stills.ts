import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type Browser, chromium, type Page } from "@playwright/test";
import { folderOf } from "../src/page.ts";
import { type Language, languages } from "../src/text.ts";
import { goByHand, loaded, moments, stopClock } from "./film.ts";

/**
 * The pictures of the page in each language: one of each scene for browsers without scripts and for those who want no motion,
 * and one for messengers. All are taken from the built page itself. Only the last one has the name of the product in it.
 */

const OUT = join(import.meta.dirname, "kept");
const pageIn = (language: Language) => pathToFileURL(join(import.meta.dirname, "../dist", folderOf(language), "index.html")).href;

const sizes = {
  wide: { width: 1440, height: 810, clip: { x: 438, y: 0, width: 1002, height: 810 } },
  // High enough for the whole window and the whole phone.
  phone: { width: 390, height: 1130, clip: { x: 0, y: 178, width: 390, height: 930 } },
};

/** A picture waits until the joke of its scene is over. Only among the limits it shows how one of them has run dry. */
const waits: Partial<Record<keyof typeof moments, [moment: number, pass: number]>> = {
  check: [moments.check, 4000],
  limits: [12.43, 2750],
};

async function open(browser: Browser, address: string, [width, height]: number[], scale: number, style: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: width!, height: height! }, deviceScaleFactor: scale });
  await stopClock(page);
  await page.goto(address);
  // Nobody plays before somebody who reads with the keyboard, and a picture is taken when they are quiet.
  await page.keyboard.press("Shift");
  await page.addStyleTag({ content: style });
  await loaded(page);
  // The answers are written, and the necks have come to rest.
  await page.clock.runFor(9500);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  await page.waitForTimeout(800);
  return page;
}

/** A browser knows how to write small pictures, so no other program is needed. */
async function small(page: Page, picture: Buffer): Promise<Buffer> {
  const data = await page.evaluate(async (data) => {
    const from = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(from.width, from.height);
    canvas.getContext("2d")!.drawImage(from, 0, 0);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/webp", quality: 0.84 })).arrayBuffer());
    return bytes.reduce((text, byte) => text + String.fromCharCode(byte), "");
  }, picture.toString("base64"));
  return Buffer.from(data, "latin1");
}

const browser = await chromium.launch({ channel: "chrome" });
// The ground is left out: the page has its own behind the picture.
const alone = "html,.ground,.plate{background:none!important}.words,.head,.foot,.room-part{visibility:hidden!important}";

/** The scenes of the film, and the picture for messengers. */
async function film(language: Language, out: string) {
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, "stills"), { recursive: true });
  for (const [size, { width, height, clip }] of Object.entries(sizes)) {
    const page = await open(browser, pageIn(language), [width, height], 2, alone);
    for (const [name, moment] of Object.entries(moments)) {
      if (name === "yours") continue;
      await goByHand(page, ...(waits[name as keyof typeof moments] ?? ([moment, 900] as const)));
      // What fades does so in its own time.
      await page.waitForTimeout(600);
      const picture = await small(page, await page.screenshot({ clip, omitBackground: true }));
      await writeFile(join(out, `stills/${name}-${size}.webp`), picture);
      console.log(`${language} ${name}-${size}.webp ${Math.round(picture.length / 1024)} kB`);
    }
    await page.close();
  }
  const card = await open(browser, pageIn(language), [1200, 630], 1, ".ways,.scene:not(#answers){visibility:hidden!important}");
  await writeFile(join(out, "picture.png"), await card.screenshot());
  await card.close();
}

/** The window that wears the themes, as somebody finds it who comes there. */
async function looks(language: Language, out: string) {
  for (const [size, width] of [["wide", 1440], ["phone", 390]] as const) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
    await page.goto(pageIn(language));
    const pane = page.locator("#looks .pane");
    await pane.scrollIntoViewIfNeeded();
    await page.locator("#looks .room").waitFor({ state: "attached" });
    await page.waitForTimeout(600);
    const picture = await small(page, await pane.screenshot());
    await writeFile(join(out, `stills/looks-${size}.webp`), picture);
    console.log(`${language} looks-${size}.webp ${Math.round(picture.length / 1024)} kB`);
    await page.close();
  }
}

// `pnpm stills looks` leaves the film as it is.
const [, , only] = process.argv;
for (const language of languages) {
  const out = join(OUT, language);
  if (only !== "looks") await film(language, out);
  await looks(language, out);
}
await browser.close();
