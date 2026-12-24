import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { fontFaces, writeFonts } from "./build/fonts.ts";
import { grain, mottle } from "./build/grain.ts";
import { cut, inside } from "./build/html.ts";
import { mark, page } from "./src/page.ts";
import { product } from "./src/product.ts";
import { sceneNames, text } from "./src/text.ts";

/** Puts the page together in dist/: a folder of files that works from any address, also from the disk. */

const here = import.meta.dirname;
const out = join(here, "dist");
const source = (path: string) => readFile(join(here, path), "utf8");
const frozen = async (name: string) => (await source(`scenes/frozen/${name}`)).replaceAll("%name%", product.name);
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

async function scenesOf(size: "wide" | "phone") {
  const scene = (name: string) => frozen(`${size}-${name}.html`);
  const parts = (html: string, name: string) => cut(html, name).map(({ from, end }) => html.slice(from, end));

  // The first screen is a part of the page. It has only the first round of the chat.
  const chat = await scene("chat");
  const now = parts(await scene("busy"), "now");
  const [first, ...more] = parts(chat, "round").map((round) => withNow(round, now));
  const thread = inside(chat, cut(chat, "thread")[0]!);
  const opening = chat.slice(0, thread.from) + first! + chat.slice(thread.end);
  const css = (await frozen(`${size}.css`)) + tight(await source("src/screen.css"));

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
      face: size === "phone" ? await scene("face") : undefined,
    },
  };
}

await rm(out, { recursive: true, force: true });
await mkdir(join(out, "stills"), { recursive: true });

const [wide, phone] = [await scenesOf("wide"), await scenesOf("phone")];
const packs = { wide: wide.pack, phone: phone.pack };
for (const [size, pack] of Object.entries(packs)) {
  await writeFile(join(out, `${size}.js`), `scenes(${JSON.stringify(size)},${JSON.stringify(pack)})`);
}

const fonts = await writeFonts(join(out, "fonts"), {
  page: JSON.stringify(text) + product.name,
  screens: [wide.first, phone.first, JSON.stringify(packs), JSON.stringify(text.lock)].join(""),
});
const styles = `${fontFaces(fonts)}${tight(await source("src/page.css"))}`;
const early = await script("src/early.ts");
await writeFile(join(out, "index.html"), page({ styles, early, wide: wide.first, phone: phone.first }));
await writeFile(join(out, "site.js"), await script("src/main.ts"));
await writeFile(join(out, "grain.png"), grain());
await writeFile(join(out, "mottle.png"), mottle());
const icon = mark.replace(/^<svg [^>]*>/, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">');
await writeFile(join(out, "icon.svg"), icon);
const stills = sceneNames.slice(0, -1).flatMap((name) => [`stills/${name}-wide.webp`, `stills/${name}-phone.webp`]);
for (const name of ["icon.png", "picture.png", ...stills]) {
  await cp(join(here, "scenes/kept", name), join(out, name)).catch(() => console.warn(`${name} is missing: pnpm stills`));
}

const kilo = (bytes: number) => `${(bytes / 1024).toFixed(1)} kB`;
const weigh = async (name: string) => `${name} ${kilo(gzipSync(await readFile(join(out, name))).length)}`;
const files = ["index.html", "site.js", "wide.js", "phone.js", "grain.png", "mottle.png"];
console.log((await Promise.all(files.map(weigh))).join(", "), "packed");
console.log(fonts.map(({ path, bytes }) => `${path} ${kilo(bytes)}`).join(", "));
