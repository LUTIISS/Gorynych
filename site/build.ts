import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { fontFaces, writeFonts } from "./build/fonts.ts";
import { grain, mottle } from "./build/grain.ts";
import { cut, inside } from "./build/html.ts";
import { folderOf, missing, nameIn, page, robots, sitemap } from "./src/page.ts";
import { product } from "./src/product.ts";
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
const tight = (css: string) => css.replace(/\/\*[^]*?\*\//g, "").replace(/\s*\n\s*/g, " ").trim();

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
  const css = (await frozen(language, `${size}.css`)) + tight(await source("src/screen.css"));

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

const windows = await Promise.all(
  languages.map(async (language) => ({
    language,
    wide: await scenesOf(language, "wide"),
    phone: await scenesOf(language, "phone"),
  })),
);
const words = languages.map((language) => texts[language]);
const fonts = await writeFonts(join(out, "fonts"), {
  page: `${JSON.stringify(words)}${product.name}${product.latin}`,
  screens: JSON.stringify([windows, words.map(({ lock }) => lock)]),
});
const css = tight(await source("src/page.css"));
const early = await script("src/early.ts");
const stills = sceneNames.slice(0, -1).flatMap((name) => [`stills/${name}-wide.webp`, `stills/${name}-phone.webp`]);
for (const { language, wide, phone } of windows) {
  const folder = join(out, folderOf(language));
  await mkdir(join(folder, "stills"), { recursive: true });
  const styles = (fontFaces(fonts) + css).replaceAll('url("', `url("${folderOf(language) && "../"}`);
  const html = page(language, { mark, paths: paths.join(""), styles, early, wide: wide.first, phone: phone.first });
  await writeFile(join(folder, "index.html"), html);
  for (const [size, { pack }] of Object.entries({ wide, phone })) {
    await writeFile(join(folder, `${size}.js`), `scenes(${JSON.stringify(size)},${JSON.stringify(pack)})`);
  }
  for (const name of ["picture.png", ...stills]) {
    const kept = join("scenes/kept", language, name);
    await cp(join(here, kept), join(folder, name)).catch(() => console.warn(`${kept} is missing: pnpm stills`));
  }
}
await writeFile(join(out, "404.html"), missing({ styles: fontFaces(fonts) + css }));
await writeFile(join(out, "sitemap.xml"), sitemap());
await writeFile(join(out, "robots.txt"), robots());
await writeFile(join(out, "CNAME"), new URL(product.address).hostname);
await writeFile(join(out, "site.js"), await script("src/main.ts"));
await writeFile(join(out, "grain.png"), grain());
await writeFile(join(out, "mottle.png"), mottle());
await cp(join(app, "web/public/icons/icon.svg"), join(out, "icon.svg"));
await cp(join(app, "web/public/icons/apple-touch-icon.png"), join(out, "icon.png"));

const kilo = (bytes: number) => `${(bytes / 1024).toFixed(1)} kB`;
const weigh = async (name: string) => `${name} ${kilo(gzipSync(await readFile(join(out, name))).length)}`;
const own = ["index.html", "wide.js", "phone.js"];
const files = [...languages.flatMap((language) => own.map((name) => folderOf(language) + name)), "site.js", "grain.png", "mottle.png"];
console.log((await Promise.all(files.map(weigh))).join(", "), "packed");
console.log(fonts.map(({ path, bytes }) => `${path} ${kilo(bytes)}`).join(", "));
