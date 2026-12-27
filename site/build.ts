import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { build, transform } from "esbuild";
import { fontFaces, writeFonts } from "./build/fonts.ts";
import { grain, mottle } from "./build/grain.ts";
import { cut, inside } from "./build/html.ts";
import { folderOf, missing, nameIn, page, robots, sitemap } from "./src/page.ts";
import { desk, mac } from "./src/desk-page.ts";
import { icons, news, sounds } from "./src/looks.ts";
import { product } from "./src/product.ts";
import type { RoomPack } from "./src/rooms.ts";
import { scores } from "./src/scores.ts";
import { type Language, languages, sceneNames, texts } from "./src/text.ts";

/**
 * Puts the page together in dist/: a folder of files that works from any address, also from the disk. The sign is that of
 * the app, its scenes are those of the app too (scenes/freeze.ts). Whatever has words in it is there in each language, beside
 * the page that needs it.
 */

const here = import.meta.dirname;
const out = join(here, "dist");
const source = (path: string) => readFile(join(here, path), "utf8");
const frozen = async (language: Language, name: string) =>
  (await source(`scenes/frozen/${language}/${name}`)).replaceAll("%name%", nameIn(language));
const app = join(here, "..");
/** The sign on its sheet, for the head of the page and for the notice on the phone. */
const paths = (await readFile(join(app, "packaging/icons/mark-bare.svg"), "utf8")).match(/<path [^>]+>/g)!;
const sheet = '<rect width="64" height="64" rx="14" fill="#242428"/>';
const mark = `<svg viewBox="0 0 64 64" fill-rule="evenodd" aria-hidden="true">${sheet}${paths.join("")}</svg>`;
/** Styles in as few letters as they need. Those of the app come as the browser has written them down, with a blank after every colon. */
const tight = async (css: string) => (await transform(css, { loader: "css", minify: true })).code.trim();

async function script(path: string) {
  const { outputFiles } = await build({
    entryPoints: [join(here, path)],
    bundle: true,
    minify: true,
    format: "iife",
    target: ["safari16.4", "chrome111", "firefox121"],
    write: false,
  });
  return outputFiles[0]!.text.trim();
}

/** An answer keeps its place while nothing is written yet, and one line in it says what is going on. */
const withNow = (round: string, now: string[]) =>
  cut(round, "lane").reduceRight((html, { from, end }, place) => {
    const [, classes = ""] = / class="([^"]*)"/.exec(html.slice(from, end)) ?? [];
    return `${html.slice(0, end - "</div>".length)}<div class="now ${classes}">${now[place]}</div></div>${html.slice(end)}`;
  }, round);

async function scenesOf(language: Language, size: "wide" | "phone") {
  const scene = (name: string) => frozen(language, `${size}-${name}.html`);
  const parts = (html: string, name: string) => cut(html, name).map(({ from, end }) => html.slice(from, end));

  // The first screen is a part of the page. It has only the first round of the chat.
  const chat = await scene("chat");
  const now = parts(await scene("busy"), "now");
  const [first, ...more] = parts(chat, "round").map((round) => withNow(round, now));
  const thread = inside(chat, cut(chat, "thread")[0]!);
  const opening = chat.slice(0, thread.from) + first! + chat.slice(thread.end);
  const css = await tight((await frozen(language, `${size}.css`)) + (await source("src/screen.css")));

  const story = await scene("story");
  return {
    first: `<style>${css}</style><div class="body">${opening}</div>`,
    pack: {
      more,
      story: parts(story, "round").slice(1),
      composer: parts(story, "composer")[0]!,
      sent: parts(await scene("sent"), "round").at(-1)!,
      overview: await scene("overview"),
      digest: parts(await scene("overview-after"), "digest")[0]!,
      board: await scene("board"),
      limits: await scene("limits"),
      scores,
      pocket:
        size === "phone"
          ? {
              face: await scene("face"),
              sessions: await scene("sessions"),
              who: await scene("who"),
              handed: await scene("handed"),
            }
          : undefined,
    },
  };
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const rooms = (path: string) => source(`scenes/frozen/rooms/${path}`);
const figures = JSON.parse(await rooms("figures.json")) as Record<string, Record<string, string>>;
const figureStyles = await rooms("figures.css");
/** What the app shows in the menu bar. macOS paints it itself, so only the shape counts. */
const inTheBar = async (name: string) => (await readFile(join(app, `packaging/icons/${name}.svg`), "utf8")).replace(/<!--.*?-->\s*/gs, "").trim();
const signs = { calm: await inTheBar("menu-bar"), needed: await inTheBar("menu-bar-needed") };
/** What the companion says looks the same in the window and out of it. */
const balloon = await tight(await source("src/balloon.css"));
const colours = await rooms("palettes.css");
/** What the figures are made of, for the page as it comes. */
const inks = /(?<=^:root\{)[^}]+/.exec(colours)![0];

/** How hard an agent can think, from the least on, and what its program does by itself. */
const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const USUAL = "Medium";

/** The rooms after the film, with the windows of a Mac or with those of a phone. The chat that wears the themes is the same in both. */
async function roomsOf(language: Language, size: "wide" | "phone"): Promise<RoomPack> {
  const up = folderOf(language) && "../";
  const taken = async (name: string) =>
    (await rooms(`${language}/${name}.html`))
      .replaceAll("%name%", nameIn(language))
      .replaceAll("%latin%", product.latin);
  const partOf = (html: string, name: string) => {
    const [part] = cut(html, name);
    if (!part) throw new Error(`no ${name}`);
    const { from, end } = inside(html, part);
    return { whole: html.slice(part.from, part.end), inside: html.slice(from, end) };
  };
  const part = async (name: string) => {
    const html = await taken(`wide-${name}`);
    return { talk: partOf(html, "talk").whole, dock: partOf(html, "dock").whole };
  };
  /** The kill switch is shown on a Mac, also where the page is on a phone. */
  const onTheMac = size === "wide" ? size : "window";
  const held = await taken(`${onTheMac}-vpn-held`);
  /** What a press makes of a scene, step by step: only the parts that change. */
  const steps = async <Part extends string>(name: string) => JSON.parse(await rooms(`${language}/${name}.json`)) as Record<string, Record<Part, string>>;
  const minds = await steps<"panel" | "button">(`${size}-mind`);
  const footOf = (html: string) => partOf(html, "foot").whole;
  const here = footOf(minds.max!.panel);
  if (!here.includes(USUAL)) throw new Error(`the panel does not say that ${USUAL} is usual`);
  const own = (await source("src/room-inside.css")) + figureStyles;
  const styles = async (name: string) => tight((await rooms(`${language}/${name}.css`)) + own);
  return {
    palettes: colours.replaceAll('url("drawings/', `url("${up}drawings/`),
    names: texts[language].looks.heroes,
    figures: figures as RoomPack["figures"],
    chat: { styles: await styles("wide"), html: await taken("wide-chat"), moods: { works: await part("works"), needed: await part("needed"), spent: await part("spent") } },
    news: {
      // The same as those of the chat, unless these windows are of another size.
      styles: size === "wide" ? undefined : await styles("phone"),
      desk: balloon + (await tight(await source("src/desk.css"))),
      icons: `${up}icons/`,
      html: Object.fromEntries(
        await Promise.all(
          news.map(async (name) => {
            if (name === "desk") return [name, desk(texts[language], { mark, signs, up, slate: await taken("wide-slate") })];
            const page = await taken(`${name === "vpn" ? onTheMac : size}-${name}`);
            const isCorner = size === "phone";
            if (isCorner && name !== "vpn") return [name, page];
            return [name, mac(texts[language], { mark, signs, up }, {
              name: nameIn(language),
              page,
              hasShield: name === "vpn",
              isCorner,
            })];
          }),
        ),
      ) as RoomPack["news"]["html"],
      mind: {
        steps: LEVELS.map((level) => {
          const { panel, button } = minds[level]!;
          return { panel: partOf(panel, "panel").inside, button: partOf(button, "button").inside };
        }),
        foots: {
          program: footOf(await taken(`${size}-mind`)),
          here: here.replace(USUAL, "%usual%"),
          same: footOf(minds[USUAL.toLowerCase()]!.panel),
          usual: footOf(minds.usual!.panel),
        },
      },
      history: Object.values(await steps<"details">(`${size}-history`)).map(({ details }) => details),
      vpn: {
        styles: size === "wide" ? undefined : await styles("window"),
        line: partOf(held, "line").whole,
        held: partOf(held, "now").inside,
      },
      task: {
        tasks: JSON.parse(await rooms(`${language}/tasks.json`)),
        taken: await taken(`${size}-task-taken`),
        begun: await taken(`${size}-task-begun`),
        again: texts[language].desk.again,
      },
    },
    out: { ...texts[language].out, download: texts[language].download },
  };
}

const windows = await Promise.all(
  languages.map(async (language) => ({
    language,
    wide: await scenesOf(language, "wide"),
    phone: await scenesOf(language, "phone"),
    rooms: { wide: await roomsOf(language, "wide"), phone: await roomsOf(language, "phone") },
  })),
);
const words = languages.map((language) => texts[language]);
const fonts = await writeFonts(join(out, "fonts"), {
  page: `${JSON.stringify(words)}${product.name}${product.latin}`,
  screens: JSON.stringify([windows, words.map(({ lock }) => lock)]),
});
const css = fontFaces(fonts) + (await source("src/page.css"));
const early = await script("src/early.ts");
const stills = [...sceneNames.slice(0, -1), "looks"].flatMap((name) => [`stills/${name}-wide.webp`, `stills/${name}-phone.webp`]);
for (const { language, wide, phone, rooms } of windows) {
  const folder = join(out, folderOf(language));
  await mkdir(join(folder, "stills"), { recursive: true });
  const styles = await tight(css.replaceAll('url("', `url("${folderOf(language) && "../"}`));
  const sleeper = figures.ilya!.sleeps!;
  const html = page(language, { mark, styles, early, wide: wide.first, phone: phone.first, sleeper });
  await writeFile(join(folder, "index.html"), html);
  for (const [size, { pack }] of Object.entries({ wide, phone })) {
    await writeFile(join(folder, `${size}.js`), `scenes(${JSON.stringify(size)},${JSON.stringify(pack)})`);
  }
  for (const [size, pack] of Object.entries(rooms)) {
    await writeFile(join(folder, `rooms-${size}.js`), `rooms(${JSON.stringify(pack)})`);
  }
  for (const name of ["picture.png", ...stills]) {
    const kept = join("scenes/kept", language, name);
    await cp(join(here, kept), join(folder, name)).catch(() => console.warn(`${kept} is missing: pnpm stills`));
  }
}
await writeFile(join(out, "404.html"), missing({ styles: await tight(css + (await source("src/missing.css"))) }));
await writeFile(join(out, "sitemap.xml"), sitemap());
await writeFile(join(out, "robots.txt"), robots());
await writeFile(join(out, "CNAME"), new URL(product.address).hostname);
await writeFile(join(out, "site.js"), await script("src/main.ts"));
// Nobody needs it for the first screen, so it is a file of its own.
await writeFile(join(out, "rooms.css"), `:root{${inks}}${figureStyles}${await tight((await source("src/pocket.css")) + (await source("src/rooms.css")) + (await source("src/deeds.css")) + (await source("src/asked.css")) + (await source("src/last.css")) + (await source("src/out.css")) + (await source("src/walk.css")))}${balloon}`);
await writeFile(join(out, "grain.png"), grain());
await writeFile(join(out, "mottle.png"), mottle());
await cp(join(app, "web/public/icons/icon.svg"), join(out, "icon.svg"));
await cp(join(app, "web/public/icons/apple-touch-icon.png"), join(out, "icon.png"));

await cp(join(here, "scenes/frozen/rooms/drawings"), join(out, "drawings"), { recursive: true });
// The programs that stand in the Dock of every Mac.
await cp(join(here, "mac"), join(out, "mac"), { recursive: true });
await mkdir(join(out, "icons"));
for (const name of new Set([...Object.values(icons), "hats"])) await cp(join(app, `web/public/icons/choice/${name}.svg`), join(out, `icons/${name}.svg`));
// Ready as it comes from the workshop: the engine, a room with a table, and a picture of each gingerbread.
await cp(join(here, "things"), join(out, "things"), { recursive: true });
await mkdir(join(out, "sounds"));
for (const name of sounds) await cp(join(app, `web/src/news/sounds/${name}.wav`), join(out, `sounds/${name}.wav`));

const kilo = (bytes: number) => `${(bytes / 1024).toFixed(1)} kB`;
const weigh = async (name: string) => `${name} ${kilo(gzipSync(await readFile(join(out, name))).length)}`;
const own = ["index.html", "wide.js", "phone.js", "rooms-wide.js", "rooms-phone.js"];
const files = [...languages.flatMap((language) => own.map((name) => folderOf(language) + name)), "site.js", "rooms.css", "grain.png", "mottle.png"];
console.log((await Promise.all(files.map(weigh))).join(", "), "packed");
console.log(fonts.map(({ path, bytes }) => `${path} ${kilo(bytes)}`).join(", "));
