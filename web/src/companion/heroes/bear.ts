import { box, disc, eye, type Hero, moving, type Piece, put, SHUT } from "../kit";
import { brings, moon } from "../props";

interface Pose {
  lid?: number;
  arm?: "down" | "holds" | "up";
}

/** She sits high and looks far, and tells him not to sit down on the stump and not to eat the pies. */
const masha = (lid = 0.95): Piece[] => [
  { d: `M4.4 27V17.6C4.4 13 15.6 13 15.6 17.6V19.6L17.2 21L15.6 22.6V27Z${eye(12.6, 19.2, lid, 1.4)}`, ink: "skin" },
  { d: disc(10.4, 23, 1.2), ink: "red", isPale: true },
  // hair, and the kerchief over it with its two ends under the chin
  { d: "M15.8 17.4C13 15.8 9.6 16.4 7.8 19L5 18C7 14 12 12.8 15.4 14.8Z", ink: "wood" },
  { d: "M16.2 16C13.6 13.6 9.2 14.4 7.4 18.4C6.6 21.6 7 24.4 9 26.8H2.6C1 21 1.6 14 6 11.2C10 9 15 11 16.2 16Z", ink: "red" },
];

const basket: Piece[] = [
  { d: "M-3 26H22L18.6 52.6H.6Z", ink: "straw" },
  { d: `${box(-2.2, 31, 23.6, 1.4)}${box(-1.6, 37, 22.4, 1.4)}${box(-0.8, 43, 21, 1.4)}${box(0, 48.6, 19.4, 1.4)}`, ink: "wood" },
  { d: box(-4.4, 24.6, 27.8, 3, 1.4), ink: "wood" },
];

/** Masha and the bear: he carries her home in a basket and does not know it. */
export function bear({ lid = 0.3, arm = "down" }: Pose = {}): Piece[] {
  const all: Piece[] = [
    { d: "M23 55h8.6v6h2.4a2.6 2.6 0 0 1 2.6 2.6v.4H22.4Z", ink: "bark", part: "left" },
    { d: "M36 55h8.6v6h2.4a2.6 2.6 0 0 1 2.6 2.6v.4H35.4Z", ink: "bark", part: "right" },
    { d: "M24 30H43C49 38 50.4 49 47.6 59H20.4C17.6 49 19 38 24 30Z", ink: "bark" },
    { d: "M33.4 35.4C42 35 48 43 47 56C41 59.4 32.6 58 29.6 52C27.4 46 28.6 39 33.4 35.4Z", ink: "wood" },
    // ears, head, snout
    { d: disc(28.6, 9, 4.6), ink: "bark" },
    { d: disc(41.6, 7.6, 4.2), ink: "bark" },
    { d: `M24 20A12 12.4 0 0 1 48 20V32H28C25 29 24 25 24 20Z${eye(42.6, 17, lid)}`, ink: "bark" },
    { d: "M45.4 18.8H51.6C55.4 18.8 57.6 21 57.6 24C57.6 27.2 55 29.4 51.4 29.4H45.4C43.6 26 43.6 22 45.4 18.8Z", ink: "wood" },
    { d: disc(56.4, 21, 2.1), ink: "dusk" },
    { d: "M47.4 25.6H54V26.8H47.4Z", ink: "dusk" },
    // the strap of the basket
    { d: "M21 30.4C27 31 31 33.6 33.4 38L31.4 39.4C29 35.6 25.6 33.4 20.8 32.8Z", ink: "straw" },
  ];
  const arms: Record<NonNullable<Pose["arm"]>, Piece> = {
    down: { d: "M29 36H38V50A4.5 4.5 0 0 1 29 50Z", ink: "bark" },
    holds: { d: "M30 37L51 38.4A3.8 3.8 0 0 1 51 46L29.4 45.4Z", ink: "bark" },
    up: { d: "M31 40L50 25.4A3.8 3.8 0 0 1 55 31.2L37.4 46.6Z", ink: "bark" },
  };
  return [...all, arms[arm]];
}

const pie = (x: number, y: number, size = 1): Piece[] => put([{ d: `M${-8 * size} 0C${-6 * size} ${-5.6 * size} ${6 * size} ${-5.6 * size} ${8 * size} 0C${5 * size} ${2.4 * size} ${-5 * size} ${2.4 * size} ${-8 * size} 0Z`, ink: "straw" }, { d: `M${-3.4 * size} ${-3 * size}h1.2v2.4h-1.2ZM${-0.4 * size} ${-3.4 * size}h1.2v2.4h-1.2ZM${2.6 * size} ${-3 * size}h1.2v2.4h-1.2Z`, ink: "wood" }], x, y);
/** The one he is not to sit down on. */
const stump: Piece[] = [
  { d: "M14 52H50L52.6 63.8H11.4Z", ink: "wood" },
  { d: "M13 49.6H51V53H13Z", ink: "straw" },
];
/** She leads him with a wooden spoon. */
const spoon: Piece[] = moving("hammer", put([{ d: box(-0.9, -10, 1.8, 11, 0.8), ink: "wood" }, { d: "M0 -17.6C3 -17.6 3.4 -14 2.6 -12C2 -10.2 -2 -10.2 -2.6 -12C-3.4 -14 -3 -17.6 0 -17.6Z", ink: "wood" }, { d: disc(0, 1, 2.4), ink: "skin" }], -1.6, 21.6, -34));

export const hero: Hero = {
  rests: () => [...masha(), ...basket, ...bear()],
  walks: () => [...masha(), ...basket, ...bear()],
  sits: () => [...stump, ...put([...masha(), ...basket, ...bear({ lid: 0.1 }).filter(({ part }) => !part)], 0, -6.4)],
  works: () => [...masha(), ...spoon, ...basket, ...bear({ lid: 0.1, arm: "holds" }), ...pie(58, 38.4)],
  needed: () => [...masha(), ...basket, ...bear({ lid: 0.95, arm: "holds" }), ...brings(59, 39)],
  // Now he may.
  done: () => [...masha(SHUT), ...basket, ...bear({ lid: SHUT, arm: "up" }), ...moving("letter", pie(58, 24, 1.3))],
  // Somebody has eaten all the pies, and everybody knows who.
  spent: () => [...masha(0.05), ...basket, ...bear({ lid: 0 }), { d: `${disc(58, 62.8, 1.1)}${disc(63, 63, 0.8)}${disc(68, 62.6, 1.2)}${disc(73, 63.1, 0.7)}`, ink: "straw" }],
  // In his den, and she on top of him.
  sleeps: () => [
    { d: "M-2 63.8C-6 48 14 38 34 39C52 40 64 48 63 63.8Z", ink: "bark" },
    { d: disc(43, 43.6, 4), ink: "bark" },
    { d: `M34 63.8C32 52 40 44.6 50 45.6C58 46.6 64 53 64 60C64 62 63.6 63.8 63 63.8Z${eye(51.6, 53.4, SHUT)}`, ink: "bark" },
    { d: "M54 55.6H62C66 55.6 68 58 68 60.2C68 62.6 66.4 63.8 64 63.8H54C52.6 61 52.6 58 54 55.6Z", ink: "wood" },
    { d: disc(67, 58, 2), ink: "dusk" },
    ...put(masha(SHUT), 40, 26, 74, [9, 20]),
    ...moon(74, 14),
  ],
};
