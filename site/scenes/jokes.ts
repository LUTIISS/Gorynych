import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Page } from "@playwright/test";
import { goByHand, loaded, moments, stopClock } from "./film.ts";

/** Each joke picture by picture, on a Mac and on a phone: shots/joke-roast.png and so on. */

const OUT = join(import.meta.dirname, "../shots");
const PAGE = pathToFileURL(join(import.meta.dirname, "../dist/index.html")).href;
const sizes = [
  { width: 1440, height: 810, columns: 4, show: 470 },
  { width: 390, height: 700, columns: 7, show: 262 },
];

interface Joke {
  /** What has to happen before the first picture. */
  begin: (page: Page) => Promise<void>;
  /** How long it is watched, in milliseconds. */
  lasts: number;
  /** Not only what is above the window. */
  isWhole?: boolean;
}

/** Presses the link, but nothing is downloaded. */
const download = (page: Page) =>
  page.locator(".get:visible").last().evaluate((link: HTMLElement) => {
    link.removeAttribute("href");
    link.click();
  });

/** A picture has no cursor of its own. */
const point = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const arrow = '<path d="M1 1v15l4-3.6 2.6 5.6 2.7-1.2-2.6-5.5h5.3z" fill="#fff" stroke="#000"/>';
      const place = `position:fixed;left:${x}px;top:${y}px;z-index:9;width:16px;height:20px`;
      document.querySelector(".cursor")?.remove();
      document.body.insertAdjacentHTML("beforeend", `<svg class="cursor" viewBox="0 0 16 20" style="${place}">${arrow}</svg>`);
    },
    [x, y],
  );

/** The pointer has been on the left for a while and goes to the right: each of them looks after it in its own way. */
async function wander(page: Page) {
  const { x, y, width } = (await page.locator(".window").boundingBox())!;
  await page.mouse.move(x + 14, y - 14);
  await page.clock.runFor(2300);
  await point(page, x + width - 26, y - 34);
  await page.mouse.move(x + width - 26, y - 34);
}

/** The pointer comes to the eye of the second head, and presses it. */
async function touch(page: Page) {
  const eye = () =>
    page.evaluate(() => {
      const paths = [...document.querySelectorAll<SVGPathElement>('.necks path[fill="var(--codex)"]')];
      const way = paths.map((path) => path.getAttribute("d")!).find((way) => way.lastIndexOf("M") > 0)!;
      return way.split("M").at(-1)!.split(/[^\d.-]+/).filter(Boolean).map(Number).slice(0, 2) as [number, number];
    });
  const [x, y] = await eye();
  await point(page, x, y);
  await page.mouse.move(x, y);
  await page.clock.runFor(120);
  await page.mouse.down();
  await page.mouse.up();
}

const jokes: Record<string, Joke> = {
  roast: { begin: (page) => goByHand(page, 2.25).then(() => goByHand(page, 2.4, 90)), lasts: 4300 },
  ring: { begin: (page) => goByHand(page, 2.96, 90), lasts: 2600 },
  push: { begin: (page) => goByHand(page, 6.6).then(() => goByHand(page, 6.95, 60)), lasts: 2300 },
  dry: { begin: (page) => goByHand(page, 11.9).then(() => goByHand(page, moments.limits, 90)), lasts: 6000 },
  eyes: { begin: wander, lasts: 2400 },
  // On the first screen it fires at its neighbor, and later at the cursor.
  duel: { begin: touch, lasts: 5000 },
  touch: { begin: (page) => goByHand(page, moments.asks).then(() => touch(page)), lasts: 2900 },
  salute: { begin: download, lasts: 2500 },
  camp: { begin: (page) => goByHand(page, moments.yours, 3000).then(() => download(page)), lasts: 2700, isWhole: true },
};

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
for (const [name, { begin, lasts, isWhole }] of Object.entries(jokes)) {
  const rows: string[] = [];
  for (const { width, height, columns, show } of sizes) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 700, hasTouch: width < 700 });
    await stopClock(page);
    await page.goto(PAGE);
    await loaded(page);
    await page.clock.runFor(9500);
    await begin(page);
    const { x, y } = (await page.locator(".window").boundingBox())!;
    const top = width < 700 ? Math.max(0, y - 92) : 0;
    const above = { x: Math.max(0, x - 60), y: top, width: width - Math.max(0, x - 60), height: y + 40 - top };
    const clip = isWhole ? { x: width < 700 ? 0 : 440, y: height - 330, width: width < 700 ? width : 1000, height: 330 } : above;
    const count = columns * (width < 700 ? 2 : 4);
    const pictures: string[] = [];
    for (let place = 0; place < count; place += 1) {
      const data = (await page.screenshot({ clip })).toString("base64");
      pictures.push(`<figure><img src="data:image/png;base64,${data}">${Math.round((lasts * place) / (count - 1))} ms</figure>`);
      await page.clock.runFor(Math.round(lasts / (count - 1)));
    }
    rows.push(`<section style="grid-template-columns:repeat(${columns},${show}px)">${pictures.join("")}</section>`);
    await page.close();
  }
  const sheet = await browser.newPage({ viewport: { width: 1948, height: 600 }, deviceScaleFactor: 1.5 });
  await sheet.setContent(`<style>
    body { margin: 16px; background: #6b6c70; color: #fff; font: 13px sans-serif }
    section { display: grid; gap: 14px; margin-bottom: 26px }
    figure { margin: 0 }
    img { display: block; width: 100% }
  </style>
  ${rows.join("")}`);
  await sheet.waitForTimeout(200);
  const file = join(OUT, `joke-${name}.png`);
  await writeFile(file, await sheet.screenshot({ fullPage: true }));
  console.log(file);
  await sheet.close();
}
await browser.close();
