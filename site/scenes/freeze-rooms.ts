import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import type { MockCore } from "../../web/tests/mock/core.ts";
import { type Language, speak, word } from "../../web/tests/mock/language.ts";
import { heroes, signs } from "../src/looks.ts";
import { APP, both, drawAgain, faces, nameIn, openApp, type View } from "./camera.ts";
import { figuresOf, signsOf, stylesOfFigures } from "./figures.ts";
import { installFreezer, type Kept } from "./in-page.ts";
import { dressedUp, onAnotherMac, onItsFeet, runOut, wentTooFar, work } from "./later.ts";
import { keepDrawings, palettes, stylesOfPalettes } from "./palettes.ts";
import { difference } from "./pictures.ts";
import { type Moment, tell } from "./world.ts";
import { markAsTaken } from "../../scripts/seen.ts";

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
  /** What to take. An open menu lies outside of the page, and of the slate only the card is wanted. */
  root?: "body" | "main";
  /** Only the last message of a long conversation with its answer, read from the beginning. */
  isLast?: boolean;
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

/** The last message becomes a field, with the mouse from its corner and with a finger from its menu, and its files are to go back. */
async function sayAnew(page: Page) {
  const message = page.getByRole("article", { name: word("Твоё сообщение", "Your message") }).last();
  const change = message.getByRole("button", { name: word("Изменить сообщение", "Edit your message") });
  await message.hover();
  if (await change.isVisible()) await change.click();
  else {
    await message.getByRole("button", { name: word("Действия с сообщением", "Actions: your message") }).click();
    await page.getByRole("menuitem", { name: word("Изменить", "Edit"), exact: true }).click();
  }
  const field = page.getByRole("textbox", { name: word("Новый текст сообщения", "New text of the message") });
  await field.fill(word("То же самое, но без нового файла.", "The same, but without a new file."));
  await page.getByRole("checkbox", { name: word("Вернуть файлы, какими они были до этого сообщения", "Put files back to how they were before this message") }).check();
  await page.getByRole("button", { name: word("Вернуть 3 файла и отправить", "Put back 3 files and send") }).waitFor();
}

/** Beside the chat, or over it on a phone: everything that runs for its project. */
async function lookAtServers(page: Page) {
  await page.getByRole("main").getByRole("button", { name: word("Показать сводку", "Show the overview") }).click();
  await page.getByRole("radio", { name: word("Серверы", "Servers") }).check();
  await page.getByText("postgres:16").waitFor();
}

/** Only the shelf with the icons: the themes and the companions stand higher up on the page of the site already. */
async function lookAtIcons(page: Page) {
  const icons = page.locator("[data-setting=icons]");
  await icons.getByRole("radio", { name: word("Колобок", "On the run") }).check();
  await page.evaluate(() => {
    const shelf = document.querySelector("[data-setting=icons]")!;
    for (const one of [...shelf.parentElement!.children]) if (one !== shelf) one.remove();
  });
}

/** A phone has less room, and with the chats of this Mac folded away those of the other one are seen as well. */
async function foldAway(page: Page) {
  if (page.viewportSize()!.width === phone.width) await page.getByRole("button", { name: word("Чаты: Магазин", "Chats: Shop") }).click();
}

/** A task on the slate that the companion on the desktop holds out. */
const writeTask = (page: Page) =>
  page.getByRole("textbox", { name: word("Что сделать?", "What should be done?") }).fill(word("Собери страницу доставки: сроки, цены, карта", "Build the page about delivery: times, prices, a map"));

const scenes = (): Scene[] => [
  { name: "chat", size: "wide", moment: "allowed", view: { path: chat, ...wide }, parts, hasCompanion: true },
  { name: "works", size: "wide", moment: "allowed", view: { path: chat, ...wide }, parts, hasCompanion: true, act: async (_, core) => work(core) },
  { name: "needed", size: "wide", moment: "waits", view: { path: chat, ...wide }, parts: { ...parts, allow: "[data-open-ask] button.bg-primary" }, hasCompanion: true },
  { name: "spent", size: "wide", moment: "allowed", view: { path: chat, ...wide }, parts, hasCompanion: true, act: async (_, core) => runOut(core) },
  // Its window is as large as the app opens it on the desktop.
  { name: "slate", size: "wide", moment: "waits", view: { path: "/slate", width: 440, height: 560, light: true }, parts: {}, root: "main", act: writeTask },
  ...(["wide", "phone"] as const).flatMap((size): Scene[] => {
    const view = size === "wide" ? wide : phone;
    const usual = { size, moment: "allowed", view: { path: chat, ...view }, parts: talk } as const;
    return [
      { ...usual, name: "back", parts: {}, isLast: true, before: wentTooFar, act: sayAnew },
      {
        ...usual,
        name: "macs",
        view: size === "wide" ? { path: "/chat/~mini~images", ...view, height: 860 } : { path: "/chats", ...view },
        parts: size === "wide" ? talk : {},
        hasSide: true,
        before: onAnotherMac,
        act: foldAway,
      },
      {
        ...usual,
        name: "servers",
        view: size === "wide" ? { path: chat, ...view, width: 1000, height: 760 } : { path: chat, ...view, height: 860 },
        parts: {},
        root: "body",
        before: onItsFeet,
        act: lookAtServers,
      },
      {
        ...usual,
        name: "things",
        view: size === "wide" ? { path: "/settings/wardrobe", ...view, width: 1000, height: 760 } : { path: "/settings/wardrobe", ...view },
        parts: {},
        before: dressedUp,
        act: lookAtIcons,
      },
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
const shorten = (page: Page, isLast = false) =>
  page.evaluate((isLast) => {
    const talk = document.querySelector<HTMLElement>(".scroller.unanchored");
    const rounds = talk?.querySelectorAll(":scope > div:nth-child(2) > *");
    if (!talk || !rounds) return;
    [...rounds].slice(0, isLast ? -1 : -2).forEach((one) => one.remove());
    talk.scrollTop = isLast ? 0 : talk.scrollHeight;
  }, isLast);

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
await writeFile(join(OUT, "signs.json"), JSON.stringify(await signsOf(signs)));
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

/** The icons in the page itself, for the same reason. */
async function withIcons(html: string): Promise<string> {
  let whole = html;
  for (const [place, name] of html.matchAll(/%icons%([\w-]+\.svg)/g)) {
    const data = (await readFile(join(APP, "public/icons/choice", name!))).toString("base64");
    whole = whole.replaceAll(place, `data:image/svg+xml;base64,${data}`);
  }
  return whole;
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
      await shorten(page, scene.isLast);
      await page.waitForTimeout(200);
      const real = await page.screenshot({ animations: "disabled" });
      const one = await page.evaluate((wish) => window.freezer.take(wish), { root: scene.root ?? "#root", parts: scene.parts, name: appName });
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
      const page = await drawAgain(browser, { width, height, html: await withIcons(html.replaceAll("%name%", appName).replaceAll("%latin%", LATIN)), styles, type, around, attributes });
      const again = await page.screenshot({ animations: "disabled" });
      const share = await difference(page, real, again);
      // The slate stands at the lower edge of its window, and alone at the upper one. There an eye has to compare the two.
      if (scene.root !== "main" && share > 0.02) broken.push(`${language} ${size} ${scene.name} differs by ${(share * 100).toFixed(1)} %`);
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
if (only.length === 0) markAsTaken("rooms");
