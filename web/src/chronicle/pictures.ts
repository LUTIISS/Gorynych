import { body, heads } from "@/companion/gorynych";
import { heroes } from "@/companion/heroes";
import { bear } from "@/companion/heroes/bear";
import { box, disc, type Ink, type Piece, put } from "@/companion/kit";
import { hammer } from "@/companion/props";
import type { DeedId } from "./deeds";

/*
 * What is on the gingerbreads. A picture is a list of pours of icing, from below to above, in the units of the companions: most of them come
 * straight from there. One more deed is a picture here, its words in both languages, and a function in crates/core/src/chronicle.rs.
 */

/** 0 lies on the dough, 1 is as thick as usual, 2 lies above the rest: it moves by that under the pointer, and is poured as thick. */
export type High = 0 | 1 | 2;

export interface Pour {
  d: string;
  color: string;
  turn?: string;
  high: High;
  isPale?: boolean;
}

export interface Picture {
  pours: Pour[];
  /** What of its plane has to be seen: left, top, right, below. */
  bounds: readonly [number, number, number, number];
}

/** Icing has one colour, by day and by night. */
const icing: Record<Ink, string> = {
  claude: "#e8703a", codex: "#1fa884", antigravity: "#3f7fdc", steel: "#aeb8c4", iron: "#6b7482", red: "#d8402f", deep: "#8a2b26", straw: "#eab06a",
  skin: "#f3c39b", wood: "#a8713f", bark: "#6f4a2e", light: "#ffb866", bone: "#eadfc9", fire: "#e2491f", heat: "#ff9a4a", moon: "#f3e6d0", smoke: "#a9a29b",
  paper: "#f0e7da", seal: "#d8402f", linen: "#fff6ea", frog: "#6cb457", moss: "#3f8a45", fur: "#75706e", dusk: "#3a2a22", water: "#5aa79a",
};
export const SUGAR = icing.linen;

/** The pieces of a companion as pours. Baked, some of them need another shade: what is dark on a page is lost on dough. */
const pour = (pieces: Piece[], high: High = 1, shades: Partial<Record<Ink, string>> = {}): Pour[] =>
  pieces.map(({ d, ink, turn, isPale }) => ({ d, color: shades[ink] ?? icing[ink], high, ...(turn && { turn }), ...(isPale && { isPale }) }));
const own = (d: string, color: Ink | `#${string}`, high: High = 1): Pour => ({ d, color: color.startsWith("#") ? color : icing[color as Ink], high });
/** At another place, as large as it is wanted there. */
const at = (pours: Pour[], x: number, y: number, size = 1, turn = 0): Pour[] =>
  pours.map((one) => ({ ...one, turn: [`translate(${x} ${y})`, turn && `rotate(${turn})`, size !== 1 && `scale(${size})`, one.turn].filter(Boolean).join(" ") }));
const mirrored = (pours: Pour[], about: number): Pour[] => pours.map((one) => ({ ...one, turn: `translate(${2 * about} 0) scale(-1 1)${one.turn ? ` ${one.turn}` : ""}` }));
/** What everybody stands on. */
const floor = (from: number, to: number, y = 65.4): Pour => own(box(from, y, to - from, 1.7, 0.8), "linen", 0);
const star = (x: number, y: number, r: number, high: High = 0): Pour => {
  const near = r * 0.16;
  return own(`M${x} ${y - r}Q${x + near} ${y - near} ${x + r} ${y}Q${x + near} ${y + near} ${x} ${y + r}Q${x - near} ${y + near} ${x - r} ${y}Q${x - near} ${y - near} ${x} ${y - r}Z`, "linen", high);
};

/** Only a head, facing right: its jaw at 0 from above, its nape at 0 from the left. */
const headOf = (way: string, ink: Ink): Pour[] => at([own(way.replace("M27.5 44V", "M27.5 18V").replace("L39.5 18A3 3 0 0 0 36.5 21V44Z", "L27.5 18Z"), ink)], -27.5, -18);
const [left, middle, right] = heads as [(typeof heads)[number], (typeof heads)[number], (typeof heads)[number]];
const drop = (x: number, y: number, r = 0.8) => own(disc(x, y, r), "linen", 2);

const three = [...pour([...body]), own(left.calm.way, "claude", 2), own(right.calm.way, "antigravity", 2), own(middle.calm.way, "codex", 2)];

/** One head has been cut off and sleeps. A new one grows already, and the others look at it. */
const young = (one: Pour): Pour => ({ ...one, turn: "translate(32 33) scale(.58) rotate(7) translate(-32 -44)" });
const grows = [
  ...pour(body.slice(0, 3)),
  own("M27.5 44V29.4L29.8 31L32 28.4L34.4 30.8L36.5 28.8V58H27.5Z", "codex"),
  ...pour([body[3]!, body[5]!]),
  own(left.calm.way, "claude"),
  own(right.calm.way, "antigravity"),
  young(own(middle.calm.way, "codex", 2)),
  ...at(headOf(middle.asleep.way, "codex"), 50.6, 63.2, 1.02),
  drop(17.6, 21.75),
  drop(46.4, 31.75),
  young(drop(46.4, 11.75, 1.15)),
];

const bun = [
  own(disc(0, 0, 13), "#eda968", 2),
  own("M-11.5 -6A13 13 0 0 1 -2 -12.85C-6 -10 -9 -6 -10 -1Q-12 -3 -11.5 -6Z", "#f8cf9f", 2),
  own(disc(-1.6, -2.4, 1.7), "#3a2016", 2),
  own(disc(6.8, -1.6, 1.7), "#3a2016", 2),
  own("M-2.5 4.2Q3.5 9.5 9 4.4Q7.6 10.6 2.6 10.4Q-1.8 9.8 -2.5 4.2Z", "#7d2a1c", 2),
  own(disc(-6.6, 2.4, 2), "#e07a4e", 2),
  own("M-4.6 -7.2L.8 -5.6L.6 -4.4L-4.8 -6ZM5 -4.8L10 -6.6L10.3 -5.4L5.2 -3.6Z", "#3a2016", 2),
];
const wide = (ink: Ink) => headOf(middle.salute.way, ink);

const warrior = heroes.ilya.rests().filter(({ d }) => /^M(23\.5 20H46|22\.5 26\.5|41\.4 31\.6|21\.5 21\.5|20\.4 19\.6)/.test(d));
const helmet = warrior.filter(({ d }) => /^M(21\.5 21\.5|20\.4 19\.6)/.test(d));
const shield = [own("M-9 -11Q0 -15 9 -11Q10 6 0 16Q-10 6 -9 -11Z", "red", 2), star(0, -1, 7.4, 2)];

const turnip = [
  own("M30 24C28 12 33 4 40 0C41 8 39 16 35 24ZM26 24C18 18 8 18 2 22C8 28 18 29 26 27ZM31 24C36 14 48 9 58 12C54 20 44 26 33 27Z", "frog", 0),
  own("M56 14C66 20 71 34 71 52L69.4 52C69.4 36 64 22 55 16Z", "linen", 0),
  own("M30 25C46 22 56 32 55 43C54 53 44 59 36 60.5C33 61 31 63.5 30 68C29 63.5 27 61 24 60.5C16 59 6 53 5 43C4 32 14 22 30 25Z", "#fbeedd"),
  own("M30 25C46 22 56 32 55 43C50 39 44 42 40 38C36 42 32 38 28 41C24 37 19 42 15 38C11 41 8 40 5 43C4 32 14 22 30 25Z", "#d86a86"),
  own(`${disc(21, 48, 1.7)}${disc(37, 48, 1.7)}`, "#3a2016", 2),
  own("M25.5 52.5Q29 50 32.5 52.5L32 53.7Q29 51.6 26 53.7Z", "#3a2016", 2),
];
/** She has made the last commit. */
const mouse = [
  own("M6 0C-1 -1 -6 -5 -12.5 -3.4L-12.8 -2C-7 -3.4 -2 1.4 6 2Z", "#d9a08c", 2),
  own("M4 3C2 -7 10 -11 17 -8C24 -6 28 -2 30 2C27 3.6 24 3.6 21 3.2H4Z", "#c9c1ba", 2),
  own(disc(18.6, -8.6, 3.3), "#c9c1ba", 2),
  own(disc(18.6, -8.6, 1.8), "#e7b3a2", 2),
  own(disc(24.6, -3, 0.95), "#2a1a14", 2),
  own(disc(30, 1.6, 1.1), "#c25a4a", 2),
];

/** That, I know not what. It has come by itself. */
const what = [
  own("M20 44H24V56L21 63H15.5V60.8H19L20 55ZM40 44H44V55L45 60.8H48.5V63H43L40 56Z", "straw"),
  own(box(9, 8, 46, 39, 4), "red"),
  own(box(6, 4, 52, 9, 2.4), "deep"),
  own(box(28, 4, 8, 43), "linen"),
  own("M32 5C24 4 14 -2 17 -8C20 -13 30 -5 32 3C34 -5 44 -13 47 -8C50 -2 40 4 32 5Z", "linen", 2),
  own(`${disc(19, 27, 4.2)}${disc(45, 27, 4.2)}`, "linen", 2),
  own(`${disc(20.2, 28, 2)}${disc(46.2, 28, 2)}`, "#2a1a14", 2),
];

/** The other one at the anvil: his hammer is up while the first one strikes. The strap of the basket stays at home. */
const smith = (() => {
  const all = bear({ lid: 0.1, arm: "up" }).filter(({ ink }) => ink !== "straw");
  const held = [...all.slice(0, -1), ...put(hammer, 53.4, 28.6, 34), ...all.slice(-1)];
  return mirrored(pour(held, 1, { bark: "#43291b", wood: "#c08a58", dusk: "#1f140f" }), 72.5);
})();

const glasses = own("M37.6 18.8a5.6 5.6 0 1 0 11.2 0a5.6 5.6 0 1 0 -11.2 0ZM39.2 18.8a4 4 0 1 1 8 0a4 4 0 1 1 -8 0ZM26 17.6H38V19.2H26Z", "linen", 2);
const moon = heroes.hut.sleeps().filter(({ ink }) => ink === "moon");
const waves = "M-28 32C-24.6 28.5 -21.2 28.5 -17.7 32C-14.3 35.5 -10.8 35.5 -7.4 32C-4 28.5 -0.5 28.5 2.9 32C6.4 35.5 9.8 35.5 13.3 32C16.7 28.5 20.1 28.5 23.6 32C27 35.5 30.5 35.5 35.6 32L35.6 34C30.5 37.5 27 37.5 23.6 34C20.1 30.5 16.7 30.5 13.3 34C9.8 37.5 6.4 37.5 2.9 34C-0.5 30.5 -4 30.5 -7.4 34C-10.8 37.5 -14.3 37.5 -17.7 34C-21.2 30.5 -24.6 30.5 -28 34Z";
/** The fish of the companions looks to the right, and here to where she has come from. Her scales are poured, not only a shine on her. */
const fish = mirrored(
  pour(put(heroes.fish.rests().filter(({ ink }) => ink !== "water"), -32, -43), 1, { fire: "#c43a22", heat: "#f08a4a", skin: "#f8b58a" }).map(({ isPale, ...one }, place, every): Pour => ({
    ...one,
    color: isPale ? "#fbd0ae" : one.color,
    high: place < every.length - 5 ? 1 : 2,
  })),
  0,
);
const trough = at([own("M0 0H46L40.5 11.6H26.4L24.6 6.4L22.4 11.6H5.5Z", "wood", 0), own("M-1.8 -1.6H47.8V1.6H-1.8Z", "straw", 0)], -18, 19);

export const pictures: Record<DeedId, Picture> = {
  fish: { bounds: [-34, -28, 44, 34], pours: [...trough, ...at(fish, 2, 0), own(waves, "linen", 0)] },
  head: { bounds: [-3, 6, 85, 68], pours: [floor(-3, 84), ...grows] },
  bun: {
    bounds: [-32, 6, 84, 70],
    pours: [
      floor(-34, 86, 68),
      own("M-8 26.5h9v1.7h-9ZM-3 20h7v1.7h-7Z", "linen", 0),
      ...at(wide("claude"), -38, 44, 1.02, -6),
      ...at(wide("codex"), -34, 66, 1.02),
      ...mirrored(at(wide("antigravity"), -20, 64, 1.34, 10), 34),
      ...at(bun, 20, 45, 1.42, 10),
    ],
  },
  check: { bounds: [-2, 0, 84, 68], pours: [floor(-2, 84), ...pour(heroes.cat.works()), glasses] },
  what: { bounds: [0, -14, 64, 67], pours: [floor(6, 58), ...what] },
  turnip: { bounds: [1, -4, 99, 72], pours: [floor(2, 90, 66.4), ...turnip, ...mirrored(at(mouse, -22, 61), 34)] },
  stove: { bounds: [-10, 0, 70, 68], pours: [floor(-4, 66), ...pour(heroes.ilya.sleeps())] },
  three: { bounds: [-3, 4, 67, 68], pours: [floor(-3, 60), ...three] },
  thirty: {
    bounds: [-10, -8, 76, 70],
    pours: [...[-22, -2, 18].flatMap((x) => at(pour(helmet, 0), x, -9.5, 0.9)), ...[-20, 2, 24].flatMap((x) => at(pour(warrior), x, 9)), ...[14, 36, 58].flatMap((x) => at(shield, x, 53, 0.95))],
  },
  night: { bounds: [-8, -10, 82, 68], pours: [floor(0, 66), ...at(pour(moon, 0), 2, 0), star(-3, 12, 3), star(70, 34, 2.4), star(8, -4, 2.2), star(78, 26, 1.8), ...pour(heroes.hut.works())] },
  iron: { bounds: [-3, -4, 123, 68], pours: [floor(-3, 121), ...pour(heroes.ilya.works()), ...smith] },
  wolf: {
    bounds: [-2, 2, 82, 68],
    pours: [floor(-6, 80), ...pour(heroes.wolf.sleeps().filter(({ ink }) => ink !== "moon")), ...pour(heroes.wolf.sleeps().filter(({ ink }) => ink === "moon"), 0), star(12, 14, 2.6), star(44, 8, 2), star(30, 26, 1.6)],
  },
};
