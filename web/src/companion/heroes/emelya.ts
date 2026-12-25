import { box, disc, eye, type Hero, moving, type Piece, press, put, SHUT } from "../kit";
import { brings, moon } from "../props";

interface Pose {
  lid?: number;
  arm?: "down" | "up" | "holds";
  hasCap?: boolean;
}

const cap: Piece[] = [
  { d: "M20.6 11.4C19.8 2.6 27 -0.6 33 0.4C38.6 1.4 41.6 5.6 41.6 10.4Z", ink: "moss" },
  { d: "M19.6 9.4L42.6 8.2L42.8 12.2L19.8 13.4Z", ink: "fur" },
];

/** Whoever says a wish aloud and then lies down again. */
function emelya({ lid = 0.3, arm = "holds", hasCap = true }: Pose = {}): Piece[] {
  const arms: Record<NonNullable<Pose["arm"]>, Piece[]> = {
    down: [{ d: "M28 33H36V47.6A4 4 0 0 1 28 47.6Z", ink: "deep" }, { d: disc(32, 50, 2.8), ink: "skin" }],
    holds: [{ d: "M27.6 33.4L34.6 31.4L45 41.4L40.4 46.6Z", ink: "deep" }, { d: disc(44, 45, 2.8), ink: "skin" }],
    up: [{ d: "M29 38L34 31.6L46.4 19.6L51 24.6L36 40Z", ink: "deep" }, { d: disc(50, 20.6, 2.8), ink: "skin" }],
  };
  return [
    // bast shoes
    { d: "M22.4 52h8v8.4h2.6a3 3 0 0 1 3 3v.6H21.6Z", ink: "straw", part: "left" },
    { d: "M33 52h8v8.4h2.6a3 3 0 0 1 3 3v.6H32.2Z", ink: "straw", part: "right" },
    { d: "M22 29C27 26.6 36 26.6 40 29L44.4 55H18.6Z", ink: "red" },
    { d: "M19.6 45.6H42.8L43.3 48.4H19.2Z", ink: "straw" },
    { d: `M24 11H40.4V18.2L44.4 21.4L40.4 23.6V26A3 3 0 0 1 37.4 29H28Q24 29 24 25Z${eye(36.4, 17.6, lid)}`, ink: "skin" },
    { d: "M36.6 25H40.4V26.2H36.6Z", ink: "deep" },
    { d: disc(33, 23.4, 1.9), ink: "red", isPale: true },
    // as if a pot had been put on his head and cut around
    { d: "M20.4 9.6C24 5 38 4.6 41.4 9V13.4H34.8L33 15V21.6H21.4C19.6 18 19.4 13 20.4 9.6Z", ink: "straw" },
    ...(hasCap ? cap : []),
    ...arms[arm],
  ];
}

/** The pike, who does everything he says. She lies to the right, with her middle at 0. */
const pike = (lid = 0.3, isOpen = false): Piece[] => [
  { d: "M-16 -0.6L-25.6 -7L-22.6 0L-25 7.4L-15.6 2Z", ink: "red" },
  { d: "M-13.4 -4.4L-9.4 -10.4L-3.6 -5.6ZM-9 5L-6.4 10.4L-1 5.6Z", ink: "red" },
  {
    d: `M-18 -1.8C-10 -7.4 3 -7 10 -4.8L21.8 -2Q23.4 -1 21.8 0.2L11 ${isOpen ? 0 : 1.2}L${isOpen ? "19.6 5.2Q20 6.8 18.2 6.8" : "20.8 2.6Q21.6 3.8 20 4.4"}C11 7.4 -6 7.4 -18 2Z${eye(9.4, -2.2, lid, 1.4)}`,
    ink: "moss",
  },
  { d: `${disc(-11, -0.4, 1.3)}${disc(-6.2, -2.6, 1.3)}${disc(-5.4, 2, 1.3)}${disc(-0.6, -1, 1.3)}${disc(1.6, 3.2, 1.1)}`, ink: "frog" },
];

const BUCKET = 54;
const bucket: Piece[] = put(
  [
    { d: "M-9.8 -17H9.8L7.8 0H-7.8Z", ink: "wood" },
    { d: "M-9.4 -13.6H9.4L9.1 -11.2H-9.1ZM-8.4 -5H8.4L8.1 -2.6H-8.1Z", ink: "iron" },
  ],
  BUCKET,
  64,
);
/** Her head looks out of the bucket: to him, or with a letter to the person. */
function looksOut({ lid = 0.3, isOpen = false, toPerson = false } = {}): Piece[] {
  const jaw = isOpen ? "L54 37.8L46.4 42.4Q46 44 47.8 44L56 42.4" : "L54 37.4L46 38.6Q45.2 39.8 46.8 40.4L56 41.6";
  const head: Piece[] = [
    { d: "M60.6 39L67.4 34.6L64.6 44.6Z", ink: "red" },
    { d: `M63.6 50C65 42 64.4 33.4 57.6 31.6C53.4 30.6 48.6 32.8 43.4 34Q41.6 35 43.2 36.2${jaw}C54.4 44.6 51 47 50 50Z${eye(56.2, 35, lid, 1.5)}`, ink: "moss" },
    { d: `${disc(60.6, 38.4, 1.1)}${disc(58.6, 42.2, 1.2)}${disc(61.6, 44.6, 1.1)}${disc(56, 46.2, 1)}`, ink: "frog" },
  ];
  const way = `translate(${2 * BUCKET + 2} 0) scale(-1 1)`;
  return [{ d: "M44.4 47.6C48 45.4 60 45.4 63.6 47.6V50H44.4Z", ink: "water" }, ...(toPerson ? head.map((piece) => ({ ...piece, turn: way })) : head), ...bucket];
}

/** The stove goes by itself, because he has said so. */
const drive: Piece[] = [
  { d: box(-1, 14, 9, 22), ink: "bone" },
  { d: box(-2.4, 12.4, 11.8, 3.6, 0.8), ink: "steel" },
  { d: box(-4, 38, 64, 22, 1.8), ink: "bone" },
  { d: box(-6, 35.6, 68, 4, 1.4), ink: "steel" },
  { d: "M36 57V49.6A7.6 7.6 0 0 1 51.2 49.6V57Z", ink: "bark" },
  { d: "M40 57C38.4 53 41.4 51.6 42.4 47.6C45.6 50 48.6 53 46.6 57Z", ink: "fire" },
];
const puffs: Piece[] = [
  { d: disc(-6, 7, 3.6), ink: "smoke" },
  { d: disc(-13.6, 3.6, 2.7), ink: "smoke" },
  { d: disc(-19.6, 1.8, 1.7), ink: "smoke" },
];
/** He lies on it with his hands behind his head. */
const lying = (lid: number): Piece[] => [
  { d: "M20 35.6C22 29.6 30 26.6 38 27.4L53 30.4V35.6Z", ink: "red" },
  { d: "M46 29L58.4 31.4A2.6 2.6 0 0 1 58.4 35.6H46Z", ink: "fur" },
  { d: "M57 27.6H60.4A2 2 0 0 1 62.4 29.6V35.6H57Z", ink: "straw" },
  ...put([{ d: `M24 11H40.4V18.2L44.4 21.4L40.4 23.6V26A3 3 0 0 1 37.4 29H28Q24 29 24 25Z${eye(36.4, 17.6, lid)}`, ink: "skin" }, { d: "M20.4 9.6C24 5 38 4.6 41.4 9V13.4H34.8L33 15V21.6H21.4C19.6 18 19.4 13 20.4 9.6Z", ink: "straw" }, ...cap], -9.4, 9.6, -58, [32, 18]),
];

/** An axe that needs nobody. */
const axe: Piece[] = moving("hammer", put([{ d: box(-1.2, -17, 2.4, 22, 1), ink: "bark" }, { d: "M-1.6 -17H4.4C8 -17 10 -15 10.4 -12.6C8 -11.4 6 -10.4 4.4 -10.6H-1.6Z", ink: "steel" }], 68, 53, 38));
const log: Piece[] = [
  { d: box(74, 55, 15, 9, 1.6), ink: "wood" },
  { d: `${disc(76.4, 59.4, 2.6)}${disc(76.4, 59.4, 1.4)}`, ink: "straw" },
];
const chips: Piece[] = moving("sparks", [{ d: "M78 48l3 1.2-2.6 1.4ZM84.6 44l2.4 2-3 .6ZM87 50.4l2.8-.8-1 2.4Z", ink: "straw" }]);

export const hero: Hero = {
  rests: () => [...looksOut(), ...emelya()],
  // He does not walk.
  walks: () => [...puffs, ...moving("hop", [...drive, ...lying(0.3)])],
  // He whispers to her what he wants.
  sits: () => [...looksOut({ lid: 0.95 }), ...press(emelya({ lid: 0.1 }), 0.86)],
  works: () => [...drive, ...lying(0.1), ...axe, ...log, ...chips],
  // She has caught it, as she catches everything.
  needed: () => [...emelya({ lid: 0.95 }), ...brings(72, 37, 10), ...looksOut({ lid: 0.95, isOpen: true, toPerson: true })],
  done: () => [
    ...bucket,
    ...moving("letter", [...put(pike(SHUT), 67, 20, -38), { d: `${disc(58, 41, 1.4)}${disc(52, 38, 1)}${disc(62, 44, 0.9)}`, ink: "water" }]),
    ...emelya({ lid: SHUT, arm: "up", hasCap: false }),
    ...put(cap, 9, -8, 24, [31, 8]),
  ],
  // She has swum away, and without her he is only a man with a bucket.
  spent: () => [
    ...emelya({ lid: 0.05, arm: "holds" }),
    ...put(bucket, 0, -2, 180, [BUCKET, 55]),
    { d: "M54 57.4C56 60 56 62.6 54 62.6C52 62.6 52 60 54 57.4Z", ink: "water" },
    { d: "M77 59.4L72 51.4L79.6 54.4L86 49.8L83.6 59.4Z", ink: "red" },
    { d: "M66 60.6C69 58 72 58 75 60.6C78 63.2 81 63.2 84 60.6C86 59 88 58.6 90 59.4V63.8H66Z", ink: "water" },
  ],
  sleeps: () => [
    ...looksOut({ lid: SHUT }),
    { d: "M-12 63.8C-12 55 -2 50 12 50.6L34 54V63.8Z", ink: "fur" },
    { d: "M-13 57H-9A2.4 2.4 0 0 1 -6.6 59.4V63.8H-13Z", ink: "straw" },
    ...put([{ d: `M24 11H40.4V18.2L44.4 21.4L40.4 23.6V26A3 3 0 0 1 37.4 29H28Q24 29 24 25Z${eye(36.4, 17.6, SHUT)}`, ink: "skin" }, { d: "M20.4 9.6C24 5 38 4.6 41.4 9V13.4H34.8L33 15V21.6H21.4C19.6 18 19.4 13 20.4 9.6Z", ink: "straw" }, ...cap], -1, 35.6),
    ...moon(68, 8),
  ],
};
