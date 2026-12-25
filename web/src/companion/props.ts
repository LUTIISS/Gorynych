import { box, disc, moving, type Piece, put } from "./kit";

// What companions have to do with, in the units of kit.ts. What is held has its hand at 0.

/** With the horn to the left, for somebody who comes from there. */
export const anvil: Piece[] = put(
  [
    { d: "M0 49.5H25V54.2H19.4L17.6 58.6H22V64H7.4V58.6H11.6L10.4 54.6C5.6 54.4 1.4 52.6 0 49.5Z", ink: "iron" },
    { d: "M4 49.5H25V51.3H6.4Z", ink: "steel" },
    { d: box(6.4, 47.2, 12, 2.4, 1), ink: "fire" },
  ],
  56,
);

export const sparks: Piece[] = moving(
  "sparks",
  [[65, 42, 1.2], [69, 37, 0.9], [76, 38, 1.3], [80.6, 42.6, 1], [82, 36, 0.8]].map(([x, y, size]): Piece => {
    const [near, far] = [size!, size! * 1.5];
    return { d: `M${x! - near} ${y}L${x} ${y! - far}L${x! + near} ${y}L${x} ${y! + far}Z`, ink: "heat" };
  }),
);

export const hammer: Piece[] = [
  { d: box(-1.4, -12, 2.8, 17, 1.2), ink: "bark" },
  { d: box(-5.4, -17, 10.8, 6.6, 1.4), ink: "steel" },
];

export const letter: Piece[] = [
  { d: box(-8, -5.4, 16, 10.8, 1.2), ink: "paper" },
  { d: "M-7.4 -4.9L0 1.2L7.4 -4.9L8 -3.9L0 2.9L-8 -3.9Z", ink: "bark", isPale: true },
  { d: disc(0, 1.1, 2.5), ink: "seal" },
];
/** It is brought by whoever has nothing else in that hand. */
export const brings = (x: number, y: number, turn = 8): Piece[] => moving("letter", put(letter, x, y, turn));

export const mug: Piece[] = [
  { d: "M-4.6 -5H4.6V5.4H-4.6Z", ink: "bark" },
  { d: "M4.6 -3H7.4A1.4 1.4 0 0 1 8.8 -1.6V1.8A1.4 1.4 0 0 1 7.4 3.2H4.6V1.4H7V-1.2H4.6Z", ink: "bark" },
  { d: "M-4.6 -2.6H4.6V-1H-4.6ZM-4.6 1.6H4.6V3.2H-4.6Z", ink: "iron" },
];

/** A flame of the site (site/src/fire.ts), a hundred units high, on a foot in the middle. */
const flame = (x: number, y: number, wide: number, high: number): Piece[] => {
  const turn = `translate(${x} ${y}) scale(${wide / 100} ${high / 100})`;
  return [
    { d: "M-16 0Q-104 -24 -85 -60Q-79 -74 -104 -94Q-55 -76 -40 -82Q-20 -90 -20 -91Q6 -84 23 -78Q50 -84 67 -101Q90 -68 84 -46Q76 -20 16 0Z", ink: "fire", turn },
    { d: "M-8 0Q-54 -14 -40 -36Q-37 -44 -52 -49Q-25 -46 -18 -49Q-9 -54 -12 -63Q5 -50 15 -47Q28 -50 35 -53Q51 -41 47 -28Q40 -12 8 0Z", ink: "heat", turn },
  ];
};

export const campfire: Piece[] = [
  ...flame(67.4, 64, 3.2, 10),
  ...flame(77, 64, 2.8, 8.4),
  ...flame(72, 64, 4.8, 17),
  { d: "M62 61.6L81 58.4l.5 2.6L62.4 64Z", ink: "bark" },
  { d: "M82 61.6L63 58.4l-.5 2.6L81.6 64Z", ink: "bark" },
];

/** A Russian stove. One sleeps on top of it, at 32. */
export const stove: Piece[] = put(
  [
    { d: box(34, 8, 10, 24), ink: "bone" },
    { d: box(32.6, 6.4, 12.8, 3.6, 0.8), ink: "steel" },
    { d: box(-6, 34, 54, 30, 1.6), ink: "bone" },
    { d: box(-8, 32, 58, 4, 1.4), ink: "steel" },
    { d: "M4 60V50A8.5 8.5 0 0 1 21 50V60Z", ink: "bark" },
    ...flame(12.5, 60, 3.4, 8),
    { d: box(30, 46, 10, 7, 1), ink: "steel" },
  ],
  14,
);

export const moon = (x: number, y: number): Piece[] => [{ d: `M${x} ${y}a6 6 0 1 0 6.6 7.8a5 5 0 1 1 -6.6 -7.8Z`, ink: "moon" }];

/** Six arms from the middle, each with two twigs. */
export const flake = (x: number, y: number, size: number, ink: Piece["ink"] = "linen"): Piece[] => {
  const [side, near, far] = [size * 0.34, size * 0.5, size * 0.86];
  const twigs = (up: 1 | -1) => `M${-side} ${up * far}L0 ${up * near}L${side} ${up * far}L${side - 0.9} ${up * (far + 0.8)}L0 ${up * (near + 1.5)}L${0.9 - side} ${up * (far + 0.8)}Z`;
  const arm = box(-0.6, -size, 1.2, 2 * size);
  return [0, 60, 120].flatMap((turn): Piece[] => [arm, twigs(1), twigs(-1)].map((d) => ({ d, ink, turn: `translate(${x} ${y}) rotate(${turn})` })));
};

/** With its lower edge on the ground. */
export const present = (x: number, wide = 15, high = 11, colors: readonly [box: Piece["ink"], ribbon: Piece["ink"]] = ["red", "linen"]): Piece[] => {
  const [left, top] = [x - wide / 2, 64 - high];
  return [
    { d: box(left, top, wide, high, 0.8), ink: colors[0] },
    { d: box(left - 0.8, top - 1, wide + 1.6, 3, 0.8), ink: colors[0] },
    { d: box(x - 1.2, top - 1, 2.4, high + 1), ink: colors[1] },
    { d: `M${x} ${top - 0.8}C${x - 6.4} ${top - 1.6} ${x - 6} ${top - 7} ${x - 2.8} ${top - 6}C${x - 1} ${top - 5.4} ${x - 0.4} ${top - 3} ${x} ${top - 0.8}Z`, ink: colors[1] },
    { d: `M${x} ${top - 0.8}C${x + 6.4} ${top - 1.6} ${x + 6} ${top - 7} ${x + 2.8} ${top - 6}C${x + 1} ${top - 5.4} ${x + 0.4} ${top - 3} ${x} ${top - 0.8}Z`, ink: colors[1] },
  ];
};
