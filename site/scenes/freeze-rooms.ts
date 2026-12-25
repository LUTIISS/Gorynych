import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import type { MockCore } from "../../web/tests/mock/core.ts";
import { type Language, speak, word } from "../../web/tests/mock/language.ts";
import { heroes } from "../src/looks.ts";
import { both, drawAgain, faces, nameIn, openApp, type View } from "./camera.ts";
import { figuresOf, stylesOfFigures } from "./figures.ts";
import { installFreezer, type Kept } from "./in-page.ts";
import { heldBack, onTheGround, reworded, runOut, strangeProject, wentOn, work } from "./later.ts";
import { keepDrawings, palettes, stylesOfPalettes } from "./palettes.ts";
import { difference } from "./pictures.ts";
import { type Moment, tell } from "./world.ts";

/**
 * Takes down what the page shows after the film: one chat in every mood, which can wear every theme, and what is new in the app. It
 * works like freeze.ts, and what comes out lies in scenes/frozen/rooms. Names after the command take only those scenes.
 *
 * Needs the built page: `pnpm build` in web/.
 */

const OUT = join(import.meta.dirname, "frozen/rooms");
const SHOTS = join(import.meta.dirname, "../shots");
/** Which rules each scene needs, for a run that takes only some of them. Of the build of the app, so it is not kept with the sources. */
const MEMORY = join(import.meta.dirname, "../node_modules/.rooms");
const only = process.argv.slice(2);
const LATIN = await nameIn("en");

type Size = "wide" | "phone";

interface Scene {
  name: string;
  size: Size;
  moment: Moment;
  view: View;
  /** The places in it that the page has to find again. */
  parts: Record<string, string>;
  /** Somebody stands on the field, and one can choose who. */
  hasCompanion?: boolean;
  /** With everything that stands at the left of a window. */
  hasSide?: boolean;
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
}

const chat = "/chat/cart";
const wide = { width: 1240, height: 600, light: true };
const phone = { width: 390, height: 720, light: true, phone: true };
/** A conversation is read at its end, however high the window is (rooms.ts). */
const talk = { talk: ".scroller.unanchored" };
const parts = { ...talk, dock: "main > div > div:last-child", companion: "[data-companion]" };

/** The files instead of the chats, with some of the folders open. */
async function openFiles(page: Page) {
  const face = page.getByRole("radiogroup", { name: word("Что показать", "What to show") }).getByRole("radio", { name: word("Файлы", "Files") });
  const elsewhere = page.getByRole("button", { name: word("Показать другую папку", "Show another folder") });
  await face.or(elsewhere).first().waitFor();
  if (await face.isVisible()) await face.check();
  else {
    // On a phone no chat is open beside them, so it begins with the folder of the project and not with that copy.
    await elsewhere.click();
    await page.getByRole("button", { name: /^keep-the-cart/ }).click();
  }
  const tree = page.getByRole("tree");
  for (const name of [/^src/, /^tests/]) await tree.getByRole("treeitem", { name }).click();
  await tree.getByRole("treeitem", { name: /^cart\.test/ }).waitFor();
}

const scenes = (): Scene[] => [
  { name: "chat", size: "wide", moment: "allowed", view: { path: chat, ...wide }, parts, hasCompanion: true },
  { name: "works", size: "wide", moment: "allowed", view: { path: chat, ...wide }, parts, hasCompanion: true, act: async (_, core) => work(core) },
  { name: "needed", size: "wide", moment: "waits", view: { path: chat, ...wide }, parts: { ...parts, allow: "[data-open-ask] button.bg-primary" }, hasCompanion: true },
  { name: "spent", size: "wide", moment: "allowed", view: { path: chat, ...wide }, parts, hasCompanion: true, act: async (_, core) => runOut(core) },
  ...(["wide", "phone"] as const).flatMap((size): Scene[] => {
    const view = size === "wide" ? wide : phone;
    const usual = { size, moment: "allowed", view: { path: chat, ...view }, parts: talk } as const;
    return [
      { ...usual, name: "files", ...(size === "phone" && { view: { path: "/files", ...view }, parts: {} }), hasSide: true, before: onTheGround, act: openFiles },
      { ...usual, name: "ways", before: reworded },
      { ...usual, name: "bounds", before: heldBack },
      { ...usual, name: "trust", view: { path: "/chat/theme", ...view }, before: strangeProject },
      { ...usual, name: "goon", before: wentOn },
    ];
  }),
];

async function open(browser: Browser, scene: Scene) {
  const opened = await openApp(browser, scene.view, (core) => {
    tell(core, scene.moment);
    const companion = scene.hasCompanion ? "maiden" : null;
    core.state.settings = { ...core.state.settings, theme: "light", palette: "newyear", companion, bubbles: [] };
    if (scene.size === "wide") core.app = { atLogin: false };
    scene.before?.(core);
  });
  const { page, core } = opened;
  page.setDefaultTimeout(8000);
  try {
    const fold = page.getByRole("button", { name: word("Свернуть панель", "Collapse the sidebar") });
    if (scene.size === "wide" && !scene.hasSide && (await fold.isVisible())) await fold.click();
    await scene.act?.(page, core);
  } catch (error) {
    await page.screenshot({ path: join(SHOTS, `broken-${scene.size}-${scene.name}.png`) });
    await page.context().close();
    await core.stop();
    throw error;
  }
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  return opened;
}

/** Only what can be seen of a long conversation, and a little more. */
const shorten = (page: Page) =>
  page.evaluate(() => {
    const talk = document.querySelector<HTMLElement>(".scroller.unanchored");
    const rounds = talk?.querySelectorAll(":scope > div:nth-child(2) > *");
    if (!talk || !rounds) return;
    [...rounds].slice(0, -2).forEach((one) => one.remove());
    talk.scrollTop = talk.scrollHeight;
  });

const file = (size: Size, name: string) => `${size}-${name}.html`;
const type = await faces();
const browser = await chromium.launch({ channel: "chrome" });
const broken: string[] = [];
await mkdir(OUT, { recursive: true });
await mkdir(MEMORY, { recursive: true });
await mkdir(SHOTS, { recursive: true });
if (only.length === 0) await rm(MEMORY, { recursive: true }).then(() => mkdir(MEMORY));

// What does not depend on a language.
const figures = await figuresOf(heroes);
await writeFile(join(OUT, "figures.json"), JSON.stringify(figures));
await writeFile(join(OUT, "figures.css"), await stylesOfFigures(figures));
const colours = await stylesOfPalettes();
await writeFile(join(OUT, "palettes.css"), colours);
await rm(join(OUT, "drawings"), { recursive: true, force: true });
await keepDrawings(join(OUT, "drawings"));

/** The colours with their drawings in them, for a page that lies nowhere. */
async function whole(): Promise<string> {
  let css = colours;
  for (const [, name] of colours.matchAll(/url\("(drawings\/[^"]+)"\)/g)) {
    const data = (await readFile(join(OUT, name!))).toString("base64");
    css = css.replaceAll(`url("${name}")`, `url("data:image/svg+xml;base64,${data}")`);
  }
  return css;
}

for (const language of ["ru", "en"] as Language[]) {
  speak(language);
  const appName = await nameIn(language);
  const out = join(OUT, language);
  await mkdir(out, { recursive: true });
  for (const size of ["wide", "phone"] as const) {
    let styles = "";
    const taken: { scene: Scene; html: string; real: Buffer }[] = [];
    const known: Record<string, Kept> = JSON.parse(await readFile(join(MEMORY, `${language}-${size}.json`), "utf8").catch(() => "{}"));
    for (const scene of scenes().filter((one) => one.size === size && (only.length === 0 || only.includes(one.name)))) {
      const opened = await open(browser, scene).catch((error: Error) => {
        broken.push(`${language} ${size} ${scene.name}: ${error.message.split("\n").slice(0, 3).join(" ")}`);
      });
      if (!opened) continue;
      const { page, core } = opened;
      await page.evaluate(`(${installFreezer.toString()})()`);
      await shorten(page);
      await page.waitForTimeout(200);
      const real = await page.screenshot({ animations: "disabled" });
      const one = await page.evaluate((wish) => window.freezer.take(wish), { root: "#root", parts: scene.parts, name: appName });
      // Folders have the name of the app in Latin letters, in every language.
      const html = one.html.replaceAll(LATIN, "%latin%");
      known[scene.name] = one.kept;
      const all = Object.values(known).reduce(both);
      // Colours and drawings of the themes come from palettes.ts. In the settings the app has all of them on one page.
      styles = (await page.evaluate((kept) => window.freezer.styles(kept), all))
        .replace(/(?:\[data-palette="[^"]+"\],?)+\{[^}]*\}/g, "")
        .replace(/url\("?\/assets\/[^)]+\)/g, "none");
      taken.push({ scene, html, real });
      await writeFile(join(out, file(size, scene.name)), html);
      console.log(`${language} ${size} ${scene.name} ${Math.round(html.length / 1024)} kB`);

      // Every theme by day and by night, as the app itself wears it.
      if (scene.name === "chat" && language === "ru") {
        for (const palette of ["graphite", ...palettes]) {
          for (const theme of ["dark", "light"]) {
            core.state.settings = { ...core.state.settings, theme, palette };
            core.push({ type: "settings", settings: core.state.settings, language });
            await page.waitForTimeout(350);
            await page.screenshot({ path: join(SHOTS, `wears-${palette}-${theme}-real.png`), animations: "disabled" });
          }
        }
      }
      await page.context().close();
      await core.stop();
    }
    await writeFile(join(MEMORY, `${language}-${size}.json`), JSON.stringify(known));
    if (!styles) continue;
    await writeFile(join(out, `${size}.css`), styles);
    console.log(`${language} ${size} styles ${Math.round(styles.length / 1024)} kB`);

    // Drawn again without the app around it, it has to look the same.
    const around = await whole();
    for (const { scene, html, real } of taken) {
      const { width, height } = scene.view;
      const attributes = 'class="room" data-wears="newyear" data-time="day"';
      const page = await drawAgain(browser, { width, height, html: html.replaceAll("%name%", appName).replaceAll("%latin%", LATIN), styles, type, around, attributes });
      const again = await page.screenshot({ animations: "disabled" });
      const share = await difference(page, real, again);
      if (share > 0.02) broken.push(`${language} ${size} ${scene.name} differs by ${(share * 100).toFixed(1)} %`);
      await writeFile(join(SHOTS, `room-${language}-${size}-${scene.name}-real.png`), real);
      await writeFile(join(SHOTS, `room-${language}-${size}-${scene.name}-frozen.png`), again);
      console.log(`${language} ${size} ${scene.name}, ${(share * 100).toFixed(2)} % differs`);
      if (scene.name === "chat" && language === "ru") {
        for (const palette of ["graphite", ...palettes]) {
          for (const [theme, time] of [["dark", "night"], ["light", "day"]] as const) {
            await page.evaluate(
              ([palette, time]) => {
                const host = document.getElementById("host")!;
                host.dataset.wears = palette;
                if (time === "day") host.dataset.time = time;
                else delete host.dataset.time;
              },
              [palette, time] as const,
            );
            await page.waitForTimeout(150);
            const worn = await page.screenshot({ animations: "disabled", path: join(SHOTS, `wears-${palette}-${theme}-frozen.png`) });
            const app = await readFile(join(SHOTS, `wears-${palette}-${theme}-real.png`));
            const share = await difference(page, app, worn);
            if (share > 0.02) broken.push(`${palette} ${theme} differs by ${(share * 100).toFixed(1)} %`);
            console.log(`${palette} ${theme}, ${(share * 100).toFixed(2)} % differs`);
          }
        }
      }
      await page.close();
    }
  }
}
await browser.close();
if (broken.length > 0) {
  console.error(`Not as in the app, the pictures are in shots/:\n${broken.join("\n")}`);
  process.exit(1);
}
