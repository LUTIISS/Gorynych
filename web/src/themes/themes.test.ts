import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { experiments, palettes } from "@/state/look";

const here = (path: string) => new URL(path, import.meta.url);
const read = (path: string) => readFileSync(here(path), "utf8");
const css = [read("../index.css"), read("./usual.css"), ...experiments.map((name) => read(`./${name}/${name}.css`))].join("\n");

type Pair = [light: string, dark: string];

/** The tokens of the block that follows these words, each with its colour in both themes. */
function tokensAfter(words: string): Map<string, Pair> {
  const at = css.indexOf(words);
  expect(at, `${words} is in the styles`).toBeGreaterThan(0);
  const block = css.slice(at, css.indexOf("\n}", at));
  const lines = block.matchAll(/--([a-z-]+): light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\);/g);
  return new Map([...lines].map(([, name, light, dark]) => [name!, [light!, dark!]]));
}

/** How much red, green and blue light there is in a colour. */
const lightIn = (hex: string) =>
  [1, 3, 5].map((at) => {
    const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [red: number, green: number, blue: number];

/** WCAG 2: how far one colour is from another for whoever reads. */
function contrast(one: string, other: string): number {
  const light = (hex: string) => {
    const [red, green, blue] = lightIn(hex);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [more, less] = [light(one), light(other)].sort((a, b) => b - a);
  return (more! + 0.05) / (less! + 0.05);
}

/** OKLab: how far one colour is from another for whoever tells them apart, whatever they stand on. */
function distance(one: string, other: string): number {
  const place = (hex: string) => {
    const [red, green, blue] = lightIn(hex);
    const long = Math.cbrt(0.41222 * red + 0.53633 * green + 0.05145 * blue);
    const middle = Math.cbrt(0.2119 * red + 0.6807 * green + 0.1074 * blue);
    const short = Math.cbrt(0.0883 * red + 0.28172 * green + 0.62998 * blue);
    return [
      0.21045 * long + 0.79362 * middle - 0.00407 * short,
      1.978 * long - 2.42859 * middle + 0.45059 * short,
      0.0259 * long + 0.78277 * middle - 0.80868 * short,
    ];
  };
  const there = place(other);
  return Math.hypot(...place(one).map((part, at) => part - there[at]!));
}

const meaning = tokensAfter(" meaning */");
const usual = tokensAfter('[data-palette="graphite"] {');
const grounds = ["background", "sidebar", "card", "raised", "sunken", "selected"];
const letters = ["foreground", "soft-foreground", "muted-foreground", "primary-text", "danger", "warning", "success"];
const code = ["code-word", "code-string", "code-number", "code-name", "code-type"];
const stands = ["gray", "blue", "green", "yellow", "orange", "red", "pink", "purple"].map((color) => `stand-${color}`);
const marks = ["ring", "claude", "codex", "antigravity", "danger-mark", "warning-mark", ...stands];

/** What stands on what, and how far apart they have to be. */
const pairsOn = (grounds: string[]): [on: string, what: string, least: number][] => [
  ...grounds.flatMap((ground) => letters.map((name): [string, string, number] => [ground, name, 4.5])),
  ...grounds.flatMap((ground) => marks.map((name): [string, string, number] => [ground, name, 3])),
  ...["background", "card", "sunken"].flatMap((ground) => code.map((name): [string, string, number] => [ground, name, 4.5])),
  ["primary", "primary-foreground", 4.5],
  ["primary-hover", "primary-foreground", 4.5],
  ["primary-tint", "primary-text", 4.5],
  ["background", "primary", 3],
  ["danger-tint", "danger", 4.5],
  ["warning-tint", "warning", 4.5],
  ["success-tint", "success", 4.5],
  ["warning-mark", "warning-mark-foreground", 4.5],
  ["found", "foreground", 4.5],
  ["track", "danger-mark", 3],
];

describe("a palette", () => {
  for (const palette of palettes) {
    const own = tokensAfter(`[data-palette="${palette}"] {`);
    // Where light falls on the ground and on the sidebar it is brighter, and there too everything has to be read. What can be read on
    // the brightest place can be read on the way there.
    const lights = (experiments as readonly string[]).includes(palette) ? ["lit", "lit-side"] : [];

    it(`${palette} can be read in both themes`, () => {
      const colorOf = (name: string) => own.get(name) ?? meaning.get(name)!;
      const weak = pairsOn([...grounds, ...lights]).flatMap(([on, what, least]) =>
        (["light", "dark"] as const).flatMap((theme, place) => {
          const found = contrast(colorOf(on)[place]!, colorOf(what)[place]!);
          return found < least ? [`${theme}: ${what} on ${on} is ${found.toFixed(2)}, less than ${least}`] : [];
        }),
      );
      expect(weak).toEqual([]);
    });

    it(`${palette} names every token, so a picture of it can lie inside a page with another one`, () => {
      expect([...own.keys()].sort()).toEqual([...usual.keys(), ...lights].sort());
    });
  }

  it("has a colour of its own for whatever waits for the person: nobody takes it for Claude or for a mistake", () => {
    // The mistake and Claude, which nobody has mixed up so far, are 0.064 apart.
    for (const [one, other] of [
      ["warning", "claude"],
      ["warning", "danger"],
      ["warning-mark", "claude"],
      ["warning-mark", "danger-mark"],
    ] as const) {
      for (const theme of [0, 1]) expect(distance(meaning.get(one)![theme]!, meaning.get(other)![theme]!), `${one} and ${other}`).toBeGreaterThan(0.075);
    }
  });

  it("tells the columns of a team apart by the colours that they have there", () => {
    for (const [at, one] of stands.entries()) {
      for (const other of stands.slice(at + 1)) {
        for (const theme of [0, 1]) expect(distance(meaning.get(one)![theme]!, meaning.get(other)![theme]!), `${one} and ${other}`).toBeGreaterThan(0.075);
      }
    }
  });

  it("leaves the colours of the programs alone", () => {
    for (const palette of palettes) {
      const own = tokensAfter(`[data-palette="${palette}"] {`);
      expect(["claude", "codex", "antigravity", "danger", "warning"].filter((name) => own.has(name))).toEqual([]);
    }
  });
});

describe("the library of themes", () => {
  it("has a folder for each, and nobody has to do more than that and a line in two lists", () => {
    const folders = readdirSync(here("."), { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? [one.name] : []));
    expect(folders.toSorted()).toEqual([...experiments].toSorted());
    for (const name of experiments) expect(read("./index.css")).toContain(`@import "./${name}/${name}.css";`);
  });

  it.each(experiments)("%s has its drawing for day and for night, small, still and without anything foreign in it", (name) => {
    const drawings = readdirSync(here(`./${name}`)).filter((file) => file.endsWith(".svg"));
    const named = [...read(`./${name}/${name}.css`).matchAll(/url\("\.\/([a-z]+\.svg)"\)/g)].map(([, file]) => file!);
    expect(drawings.toSorted()).toEqual(named.toSorted());
    expect(drawings.length === 0 || drawings.length === 2).toBe(true);
    for (const file of drawings) {
      const svg = read(`./${name}/${file}`);
      expect(svg.length).toBeLessThan(10_000);
      expect(svg).not.toMatch(/<(script|style|animate|image|foreignObject|filter)|https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
  });
});
