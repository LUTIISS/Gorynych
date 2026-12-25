import { cp, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The colours, the light and the drawing of some themes of the app, as styles for the page. In the app one token has day and night in it;
 * here each has a line of its own for both, because a browser from last year does not know `light-dark()`.
 */

const APP = join(import.meta.dirname, "../../web/src");

/** The one without a mark is what the app comes with. The others are those that differ most from each other. */
export const palettes = ["newyear", "stove", "lake", "village", "birch"] as const;
export type Palette = "graphite" | (typeof palettes)[number];

type Time = "day" | "night";
type Tokens = Map<string, string>;

/** What a block of the styles says about tokens. None of them has a semicolon or a brace outside of a string. */
function tokensOf(css: string, words: string): Tokens {
  const at = css.indexOf(words);
  if (at < 0) throw new Error(`${words} is not in the styles`);
  const from = css.indexOf("{", at) + 1;
  const plain = css.slice(from).replace(/\/\*[^]*?\*\//g, "");
  const found: Tokens = new Map();
  let line = "";
  let quote = "";
  for (const letter of plain) {
    if (quote) quote = letter === quote ? "" : quote;
    else if (letter === '"') quote = letter;
    else if (letter === "}") break;
    if (letter !== ";" || quote) {
      line += letter;
      continue;
    }
    const [, name, value] = /^\s*(--[\w-]+):\s*([^]+)$/.exec(line) ?? [];
    if (name) found.set(name, value!.replace(/\s*\n\s*/g, " ").trim());
    line = "";
  }
  return found;
}

const BOTH = /light-dark\(\s*((?:[^(),]|\([^()]*\))+),\s*((?:[^()]|\([^()]*\))+)\)/g;
const at = (time: Time, value: string) => value.replace(BOTH, time === "day" ? "$1" : "$2");
const isOfBoth = (value: string) => value.includes("light-dark(");

/** Names of drawings that have to lie beside the page. */
const drawing = (palette: string, time: Time) => `drawings/${palette}-${time}.svg`;

/** Whoever wears it: the page itself with every window in it, or only one that is marked. */
const wearers = (palette: string, time: Time) => {
  const mark = `[data-wears="${palette}"]${time === "day" ? '[data-time="day"]' : ""}`;
  return `${mark},${mark} .screen,${mark} .room:not([data-wears])`;
};
const block = (selector: string, tokens: Iterable<[string, string]>) =>
  `${selector}{${[...tokens].map(([name, value]) => `${name}:${value}`).join(";")}}`;

export async function stylesOfPalettes(): Promise<string> {
  const read = (path: string) => readFile(join(APP, path), "utf8");
  const index = await read("index.css");
  const usual = tokensOf(await read("themes/usual.css"), '[data-palette="graphite"]');
  // What a colour means is the same in every theme, and so is what companions are made of.
  const meaning = new Map([...tokensOf(index, ":root {\n  /* Letters")].filter(([, value]) => isOfBoth(value)));
  const none = tokensOf(await read("themes/light.css"), "  :root,\n  [data-palette]");
  const of = (tokens: Tokens, time: Time, name = ""): [string, string][] =>
    [...tokens].flatMap(([token, value]) => {
      // One drawing at a time, so the browser never asks for the other one.
      const drawn = /^--(shore|trunk)-(day|night)$/.exec(token);
      if (drawn && drawn[2] !== time) return [];
      return [[drawn ? `--${drawn[1]}-day` : token, value.startsWith('url("./') ? `url("${drawing(name, time)}")` : at(time, value)]];
    });
  const all = [
    // Beside the windows only the companions need them, and the page is dark as it comes.
    block(":root", of(new Map([...tokensOf(index, ":root {\n  /* Letters")].filter(([name]) => name.startsWith("--ink-"))), "night")),
    // The rooms were taken down by day.
    block(".room", of(meaning, "night")),
    block('[data-time="day"],[data-time="day"] .screen,[data-time="day"] .room', of(meaning, "day")),
    ...(["night", "day"] as const).map((time) => block(wearers("graphite", time), [...of(usual, time), ...of(none, "day")])),
  ];
  for (const palette of palettes) {
    const own = tokensOf(await read(`themes/${palette}/${palette}.css`), `[data-palette="${palette}"]`);
    for (const time of ["night", "day"] as const) {
      // Whatever it leaves out has to be nothing again, or it would keep what was worn before.
      all.push(block(wearers(palette, time), new Map([...of(none, "day"), ...of(own, time, palette)])));
    }
  }
  return all.join("\n");
}

/** Copies the drawings as they are. */
export async function keepDrawings(out: string) {
  await mkdir(out, { recursive: true });
  for (const palette of palettes) {
    for (const time of ["day", "night"]) {
      await cp(join(APP, `themes/${palette}/${time}.svg`), join(out, `${palette}-${time}.svg`)).catch(() => {});
    }
  }
}
