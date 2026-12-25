import { box, disc, eye, type Hero, moving, type Piece, press, put, SHUT } from "../kit";
import { brings, moon } from "../props";

interface Pose {
  lid?: number;
  mouth?: "grin" | "open" | "flat";
  isBitten?: boolean;
}

const whole = disc(32, 47, 16.5);
/** Teeth have been here: two arcs out of the round, and the crumb that shows behind the crust. */
const bitten = (deep: number) => {
  const [x, y] = [32 + deep * 0.79, 47 - deep * 0.62].map((one) => Math.round(one * 100) / 100);
  return `M35.43 30.86A6 6 0 0 0 ${x} ${y}A6 6 0 0 0 48.49 47.58A16.5 16.5 0 1 1 35.43 30.86Z`;
};
const mouths: Record<NonNullable<Pose["mouth"]>, string> = {
  grin: "M34.4 50.4Q40.6 55.6 47 50.2Q46 57.4 39.8 57Q35.2 56.4 34.4 50.4Z",
  open: "M37.6 51.4a3.4 3 0 1 0 6.8 0a3.4 3 0 1 0 -6.8 0Z",
  flat: "M35.6 52.8H45.4V54H35.6Z",
};

/** The bun. He has run away from everybody who wanted him, and only a limit takes a bite out of him. */
function bun({ lid = 0.3, mouth = "grin", isBitten = false }: Pose = {}): Piece[] {
  const eyes = eye(34.6, 44, lid, 2) + (isBitten ? "" : eye(43.4, 44.4, lid, 2));
  return [
    ...(isBitten ? [{ d: bitten(12.4), ink: "linen" } satisfies Piece] : []),
    { d: (isBitten ? bitten(9.4) : whole) + eyes, ink: "skin" },
    { d: "M17.6 40.4A16.5 16.5 0 0 1 28 31A22 22 0 0 0 19.6 45.4Q17.2 43 17.6 40.4Z", ink: "linen", isPale: true },
    { d: disc(28.6, 50.4, 2.5), ink: "heat", isPale: true },
    { d: mouths[mouth], ink: "deep" },
    { d: `M31.2 38.4L37.4 39.9L37 41.2L30.9 39.7Z${isBitten ? "" : "M41.4 40.4L47 38.2L47.5 39.4L41.8 41.7Z"}`, ink: "bark" },
  ];
}

/** He rolls out dough for the next ones, who will run away as well. */
const dough: Piece[] = [
  { d: box(53, 59.8, 29, 4, 2), ink: "skin" },
  ...moving("hammer", put([{ d: box(-13, -1, 26, 2, 1), ink: "bark" }, { d: box(-8.6, -3, 17.2, 6, 2.6), ink: "wood" }], 67, 55.6, -8)),
];
const crumbs: Piece = { d: `${disc(54, 62.6, 1.2)}${disc(59, 63, 0.8)}${disc(64.6, 62.4, 1.4)}${disc(70, 63.1, 0.7)}`, ink: "skin" };
const speed: Piece = { d: "M4 36H12V37.4H4ZM0 45H10V46.4H0ZM5 54H12.6V55.4H5Z", ink: "smoke" };

export const hero: Hero = {
  rests: () => bun(),
  walks: () => [speed, ...moving("hop", bun())],
  sits: () => press(bun({ lid: 0.1 }), 0.92),
  works: () => [...bun({ lid: 0.1 }), ...dough],
  needed: () => [...bun({ lid: 0.95, mouth: "open" }), ...brings(60, 48)],
  done: () => [...put(bun({ lid: SHUT }), 0, -8, -12, [32, 47]), { d: "M20 63.8C24 61.8 40 61.8 44 63.8Z", ink: "smoke", isPale: true }, { d: "M62 14l1.6 4 4 1.6-4 1.6L62 25.2l-1.6-4-4-1.6 4-1.6ZM8 22l1.2 3 3 1.2-3 1.2L8 30.4l-1.2-3-3-1.2 3-1.2Z", ink: "linen", part: "letter" }],
  spent: () => [...bun({ lid: 0.05, mouth: "flat", isBitten: true }), crumbs],
  // On the window-sill, where he was put to cool down. That is how it began.
  sleeps: () => [
    { d: `${box(4, 12, 56, 47)}${box(7.6, 15.6, 23, 43)}${box(33.4, 15.6, 23, 43)}`, ink: "wood" },
    ...moon(42, 20),
    ...put(bun({ lid: SHUT, mouth: "flat" }), 0, -5),
    { d: box(0, 58.4, 64, 5.4, 1), ink: "bark" },
  ],
};
