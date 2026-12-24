import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type Browser, chromium, type Page } from "@playwright/test";
import { mark } from "../src/page.ts";
import { goTo, loaded, moments, written } from "./film.ts";

/**
 * The pictures of the page: one of each scene for browsers without scripts and for those who want no motion, one for
 * messengers, and the icon. All are taken from the built page itself. The name of the product is in none of them.
 */

const OUT = join(import.meta.dirname, "kept");
const PAGE = pathToFileURL(join(import.meta.dirname, "../dist/index.html")).href;

const sizes = {
  wide: { width: 1440, height: 810, clip: { x: 438, y: 0, width: 1002, height: 810 } },
  // High enough for the whole window and the whole phone.
  phone: { width: 390, height: 1130, clip: { x: 0, y: 178, width: 390, height: 930 } },
};

async function open(browser: Browser, width: number, height: number, scale: number, style: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.goto(PAGE);
  await page.addStyleTag({ content: style });
  await loaded(page);
  await written(page);
  // The bars still swing for a moment.
  await page.waitForTimeout(2500);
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

await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, "stills"), { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });

// The ground is left out: the page has its own behind the picture.
const alone = "html,.ground,.plate{background:none!important}.words,.head,.end{visibility:hidden!important}";
for (const [size, { width, height, clip }] of Object.entries(sizes)) {
  const page = await open(browser, width, height, 2, alone);
  for (const [name, moment] of Object.entries(moments)) {
    if (name === "yours") continue;
    await goTo(page, moment);
    const picture = await small(page, await page.screenshot({ clip, omitBackground: true }));
    await writeFile(join(OUT, `stills/${name}-${size}.webp`), picture);
    console.log(`${name}-${size}.webp ${Math.round(picture.length / 1024)} kB`);
  }
  await page.close();
}

const card = await open(browser, 1200, 630, 1, ".ways,.name,.scene:not(#answers){visibility:hidden!important}");
await writeFile(join(OUT, "picture.png"), await card.screenshot());
await card.close();

const icon = await browser.newPage({ viewport: { width: 180, height: 180 } });
// iOS rounds the corners by itself.
await icon.setContent(`<style>body{margin:0}svg{display:block;width:180px}</style>${mark.replace(' rx="7"', "")}`);
await writeFile(join(OUT, "icon.png"), await icon.screenshot());
await browser.close();
