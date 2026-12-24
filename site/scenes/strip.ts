import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type BrowserType, chromium, webkit } from "@playwright/test";
import { loaded, written } from "./film.ts";

/** The whole way through the page as a strip of pictures, one for every tenth of it: shots/strip-1440-chrome.png and so on. */

const OUT = join(import.meta.dirname, "../shots");
const PAGE = pathToFileURL(join(import.meta.dirname, "../dist/index.html")).href;
const STEPS = 10;

const sizes = [
  { width: 390, height: 664, columns: 11, show: 300 },
  { width: 820, height: 1180, columns: 6, show: 440 },
  { width: 1440, height: 810, columns: 3, show: 900 },
];
const engines: [name: string, type: BrowserType, channel?: string][] = [
  ["chrome", chromium, "chrome"],
  ["webkit", webkit],
];

await mkdir(OUT, { recursive: true });
for (const [name, type, channel] of engines) {
  const browser = await type.launch({ channel });
  for (const { width, height, columns, show } of sizes) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, locale: "ru-RU" });
    await page.goto(PAGE);
    await loaded(page);
    await written(page);
    await page.waitForTimeout(2000);
    const pictures: string[] = [];
    for (let step = 0; step <= STEPS; step += 1) {
      await page.evaluate((share) => {
        scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * share);
      }, step / STEPS);
      await page.waitForTimeout(1100);
      pictures.push((await page.screenshot({ type: "jpeg", quality: 88 })).toString("base64"));
    }
    const viewport = { width: columns * (show + 16) + 16, height: 600 };
    const sheet = await browser.newPage({ viewport, deviceScaleFactor: 1.5 });
    await sheet.setContent(`<style>
      body { margin: 16px; display: grid; grid-template-columns: repeat(${columns}, ${show}px); gap: 16px }
      body { background: #6b6c70; color: #fff; font: 14px sans-serif }
      figure { margin: 0 }
      img { display: block; width: 100% }
    </style>
    ${pictures.map((data, step) => `<figure><img src="data:image/jpeg;base64,${data}">${step * STEPS} %</figure>`).join("")}`);
    await sheet.waitForTimeout(300);
    const file = join(OUT, `strip-${width}-${name}.png`);
    await writeFile(file, await sheet.screenshot({ fullPage: true }));
    console.log(file);
    await sheet.close();
    await page.close();
  }
  await browser.close();
}
