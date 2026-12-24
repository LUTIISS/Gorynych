import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import subsetFont from "subset-font";

/** Only the letters that stand on the page, and only the weights that are used. The licenses go along with the files. */

const base = join(import.meta.dirname, "../node_modules/@fontsource-variable");

interface Font {
  family: string;
  /** Its folder in the package, and the file without the name of the script. */
  folder: string;
  axis: string;
  /** Which letters it has to know. */
  words: "page" | "screens";
  /** The one number a direction of the type is fixed at, or the range that stays. */
  axes: Record<string, number | { min: number; max: number }>;
  weights: string;
}

const fonts: Font[] = [
  {
    family: "Commissioner Site",
    folder: "commissioner",
    axis: "full",
    words: "page",
    // The ends of the strokes open a little: that gives the headings their voice.
    axes: { FLAR: 100, VOLM: 40, slnt: 0, wght: { min: 400, max: 600 } },
    weights: "400 600",
  },
  // What the app itself is set in.
  {
    family: "Geist Variable",
    folder: "geist",
    axis: "wght",
    words: "screens",
    axes: { wght: { min: 400, max: 600 } },
    weights: "400 600",
  },
  {
    family: "Geist Mono Variable",
    folder: "geist-mono",
    axis: "wght",
    words: "screens",
    axes: { wght: 400 },
    weights: "400",
  },
];

const scripts = {
  latin: {
    has: (code: number) => code < 0x400 || (code >= 0x2000 && code < 0x2116),
    range: "U+0000-02FF,U+2000-206F,U+2122,U+2212",
  },
  cyrillic: {
    has: (code: number) => (code >= 0x400 && code < 0x500) || code === 0x2116,
    range: "U+0301,U+0400-04FF,U+2116",
  },
};

export interface Written {
  family: string;
  path: string;
  range: string;
  weights: string;
  bytes: number;
}

export async function writeFonts(out: string, words: Record<Font["words"], string>): Promise<Written[]> {
  await mkdir(out, { recursive: true });
  const written: Written[] = [];
  for (const { family, folder, axis, words: from, axes, weights } of fonts) {
    for (const [script, { has, range }] of Object.entries(scripts)) {
      const letters = [...new Set(words[from])].filter((letter) => has(letter.codePointAt(0)!)).join("");
      const file = await readFile(join(base, folder, "files", `${folder}-${script}-${axis}-normal.woff2`));
      const small = await subsetFont(file, letters, { targetFormat: "woff2", variationAxes: axes });
      const name = `${folder}-${script}.woff2`;
      await writeFile(join(out, name), small);
      written.push({ family, path: `fonts/${name}`, range, weights, bytes: small.length });
    }
    await cp(join(base, folder, "LICENSE"), join(out, `${folder}-LICENSE.txt`));
  }
  return written;
}

export const fontFaces = (fonts: Written[]) =>
  fonts
    .map(
      ({ family, path, range, weights }) =>
        `@font-face{font-family:"${family}";src:url("${path}") format("woff2");` +
        `font-weight:${weights};font-display:swap;unicode-range:${range}}`,
    )
    .join("");
