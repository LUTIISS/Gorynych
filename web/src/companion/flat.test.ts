import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Provider } from "@/api/types";
import type { Doing } from "@/heads/doing";
import { experiments, palettes } from "@/state/look";
import { en } from "@/text/en";
import { ru } from "@/text/ru";
import { type AtWork, Figure } from "./figure";
import { absolute, flat, type Matrix, type Shape } from "./flat";
import type { Pose } from "./kit";
import { type Companion, companions } from "./mood";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = ["../index.css", "../themes/usual.css", ...experiments.map((name) => `../themes/${name}/${name}.css`)].map(read).join("\n");

/** On the desktop he has nowhere to walk to. */
const poses = ["rests", "sits", "works", "needed", "done", "spent", "sleeps"] as const satisfies Pose[];
const drawn = (who: Companion, pose: Pose, atWork: AtWork = {}) => flat(renderToStaticMarkup(createElement(Figure, { who, pose, atWork, busy: true })));

const programs: Provider[] = ["claude", "codex", "antigravity"];
/** What a head can be seen doing. Writing and working look the same. */
const doings: (Doing | undefined)[] = [undefined, "waits", "works", "checks", "thinks"];

/** The heads of Gorynych are the programs, so he has a picture for everything that they do together. */
function ofGorynych(): [name: string, shapes: Shape[]][] {
  const all = doings.flatMap((claude) => doings.flatMap((codex) => doings.map((antigravity) => ({ claude, codex, antigravity }))));
  return all.flatMap((together): [string, Shape[]][] => {
    const atWork = Object.fromEntries(Object.entries(together).filter(([, doing]) => doing)) as AtWork;
    const [waits, works] = [Object.values(atWork).includes("waits"), Object.keys(atWork).length > 0];
    if (!works) return [];
    const pose = waits ? "needed" : "works";
    return [[`${pose} ${programs.map((program) => atWork[program] ?? "-").join(" ")}`, drawn("gorynych", pose, atWork)]];
  });
}

/** As many as there are different ones, and each named by its place. */
function shelf<T>(keyOf: (one: T) => string = String) {
  const places = new Map<string, number>();
  const all: T[] = [];
  const put = (one: T): number => {
    const key = keyOf(one);
    if (!places.has(key)) places.set(key, all.push(one) - 1);
    return places.get(key)!;
  };
  return { all, put };
}

/** The colours of a token by day and by night, in one palette. A program looks the same in all of them. */
function colorOf(token: string, palette = "graphite"): [day: string, night: string] {
  const own = css.indexOf(`[data-palette="${palette}"] {`);
  const block = css.slice(own, css.indexOf("\n}", own));
  const line = (from: string) => new RegExp(`--${token}: (?:light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\)|var\\(--([a-z-]+)\\));`).exec(from);
  const found = line(block) ?? line(css);
  if (!found) throw new Error(`${token} is not in the styles`);
  return found[3] ? colorOf(found[3], palette) : [found[1]!, found[2]!];
}

const TOKENS = ["background", "card", "raised", "sunken", "border", "input", "foreground", "soft-foreground", "muted-foreground", "primary", "primary-hover", "primary-foreground"];

/** Everything that the app needs to draw him, and what he says stands on. */
function drawings(): string {
  const [ways, inks] = [shelf<string>(), shelf<string>()];
  const places = shelf<Matrix>((place) => place.map((number) => Math.round(number * 1e4) / 1e4 || 0).join(" "));
  const kept = ({ way, ink, isPale, place, move, inside }: Shape) => ({
    way: ways.put(way),
    ink: inks.put(ink),
    ...(isPale && { pale: true }),
    place: places.put(place),
    ...(move && { move, inside: places.put(inside) }),
  });
  const figures = Object.fromEntries(
    companions.map((who) => {
      const usual = poses.map((pose): [string, Shape[]] => [pose, drawn(who, pose)]);
      return [who, Object.fromEntries([...usual, ...(who === "gorynych" ? ofGorynych() : [])].map(([name, shapes]) => [name, shapes.map(kept)]))];
    }),
  );
  const lines = (all: Record<string, unknown>) => `{\n${Object.entries(all).map(([name, one]) => `    ${JSON.stringify(name)}: ${JSON.stringify(one)}`).join(",\n")}\n  }`;
  const names = companions.map((who) => [who, [ru.text.companion.names[who], en.text.companion.names[who]]]);
  const looks = Object.fromEntries(palettes.map((palette) => [palette, Object.fromEntries(TOKENS.map((token) => [token, colorOf(token, palette)]))]));
  const inksOf = Object.fromEntries(inks.all.map((ink) => [ink, colorOf(css.includes(`--ink-${ink}:`) ? `ink-${ink}` : ink)]));
  const people = Object.entries(figures).map(([who, all]) => `  ${JSON.stringify(who)}: ${lines(all)}`);
  return [
    "{",
    `"ways": [\n${ways.all.map((way) => JSON.stringify(way)).join(",\n")}\n],`,
    `"places": [\n${places.all.map((place) => JSON.stringify(place.map((number) => Math.round(number * 1e4) / 1e4 || 0))).join(",\n")}\n],`,
    `"inks": ${JSON.stringify(Object.entries(inksOf))},`,
    `"names": ${JSON.stringify(names)},`,
    `"looks": ${lines(looks)},`,
    `"figures": {\n${people.join(",\n")}\n}`,
    "}\n",
  ].join("\n");
}

describe("the companion on the desktop of the Mac", () => {
  // After a change of a figure or of a colour: pnpm exec vitest run src/companion/flat.test.ts -u
  it("is drawn from the same outlines and colours as on the page", async () => {
    await expect(drawings()).toMatchFileSnapshot("../../../apps/mac/src/companion/drawings.json");
  });

  it("has everything that the page draws, with whatever moves standing where it stands there", () => {
    const smith = drawn("gorynych", "works", { codex: "works" });
    const hammer = smith.filter(({ move }) => move?.name === "strike");
    expect(hammer).toHaveLength(2);
    // The hand that holds it is the mouth of the head in the middle, and it hangs down from there.
    expect(hammer[0]!.place.slice(4)).toEqual([56.6, 18.7]);
    expect(smith.filter(({ move }) => move?.name === "spark")).toHaveLength(5);
    const other = drawn("gorynych", "works", { claude: "works" });
    const anvil = other.find(({ ink }) => ink === "iron")!;
    expect(anvil.place[0], "the first head looks the other way, and so does its anvil").toBe(-1);
    const letter = drawn("gorynych", "needed", { antigravity: "waits" }).filter(({ move }) => move?.name === "hand-over");
    expect(letter.map(({ ink, isPale }) => [ink, isPale])).toEqual([["paper", false], ["bark", true], ["seal", false]]);
  });
});

/** Points of an outline in absolute words. */
const pointsOf = (way: string) => (way.match(/-?[\d.]+/g) ?? []).map(Number);

describe("an outline in absolute words", () => {
  it("says the same as one that was written the short way", () => {
    expect(absolute("m1 2h3v4l-1-1z")).toBe("M1 2L4 2L4 6L3 5Z");
    expect(absolute("M0 0 5 5 6 7")).toBe("M0 0L5 5L6 7");
    expect(absolute("M10 10ZM1 1zl1 1")).toBe("M10 10ZM1 1ZL2 2");
    expect(absolute("M0 0c1 0 2 1 2 2s1 2 2 2")).toBe("M0 0C1 0 2 1 2 2C2 3 3 4 4 4");
    expect(absolute("M0 0Q3 0 3 3T6 6")).toBe("M0 0C2 0 3 1 3 3C3 5 4 6 6 6");
    expect(() => absolute("M0 0L5")).toThrow("not to be read");
  });

  it("goes round where an arc went round", () => {
    const circle = absolute("M-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0Z");
    const curves = circle.split("C").slice(1);
    expect(curves).toHaveLength(4);
    for (const [x, y] of curves.map((curve) => pointsOf(curve).slice(4))) expect(Math.hypot(x!, y!)).toBeCloseTo(5, 1);
    // Its two marks may stand close to each other, and one that is too small to reach is made larger.
    expect(absolute("M0 0a2.6 2.6 0 012.6 2.6")).toBe(absolute("M0 0A2.6 2.6 0 0 1 2.6 2.6"));
    expect(pointsOf(absolute("M0 0A1 1 0 0 1 10 0")).slice(-2)).toEqual([10, 0]);
    // To the right and to the left.
    expect(pointsOf(absolute("M0 0A5 5 0 0 1 10 0"))[3]).toBeLessThan(0);
    expect(pointsOf(absolute("M0 0A5 5 0 0 0 10 0"))[3]).toBeGreaterThan(0);
  });
});
