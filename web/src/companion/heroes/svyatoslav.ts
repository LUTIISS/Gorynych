import { box, disc, eye, type Hero, moving, type Piece, put, SHUT } from "../kit";
import { brings, moon } from "../props";

interface Pose {
  lid?: number;
  arm?: "down" | "holds" | "up";
  hasShield?: boolean;
  /** How far he leans on his shield, in degrees. */
  lean?: number;
}

const boots: Piece[] = [
  { d: "M24.4 53h6.6v8h2.4a2.6 2.6 0 0 1 2.6 2.6v.4H24.4Z", ink: "bark", part: "left" },
  { d: "M35.6 53h6.6v8h2.4a2.6 2.6 0 0 1 2.6 2.6v.4H35.6Z", ink: "bark", part: "right" },
];
/** As tall as they were then, with a white sun. */
const shield: Piece[] = [
  { d: "M4.4 25C9.6 25 12.4 28 12.4 33.4C12.4 44.6 9 55 4.4 63.8C-.2 55 -3.6 44.6 -3.6 33.4C-3.6 28 -.8 25 4.4 25Z", ink: "deep" },
  { d: "M4.4 31.4L5.9 35.3L9.9 33.9L8.5 37.9L12 40L8.5 42L9.9 46L5.9 44.7L4.4 48.6L2.9 44.7L-1.1 46L.3 42L-3.2 40L.3 37.9L-1.1 33.9L2.9 35.3Z", ink: "linen" },
];

/** Young prince Svyatoslav: fair hair to the shoulders under a band, a short beard, a red cloak with a clasp. He sent word before he came. */
function prince({ lid = 0.3, arm }: Pose): Piece[] {
  const all: Piece[] = [
    // the shirt, long and white, with a red hem and a belt
    { d: "M25 33H43C44.6 41 45.4 49 45.8 56.6H22.4Z", ink: "linen" },
    { d: "M22.6 53.6H45.6L45.8 56.8H22.4Z", ink: "red" },
    { d: "M24 45H44.8L45 47.8H23.8Z", ink: "straw" },
    // the cloak over one shoulder
    { d: "M22 34.6C16 41 13.4 50 12.8 59.4L28.4 59.8C28 51 31 43 40.6 37.6L38 33.6Z", ink: "red" },
    { d: "M16.6 46.5C14.4 50.5 13.2 55 12.8 59.4L18 59.6C17.8 55 17.4 50.5 16.6 46.5Z", ink: "deep" },
    { d: `M27.6 33.8V15H46V22L49.2 25L46 26.8V33.8Z${eye(41, 21.8, lid)}`, ink: "skin" },
    { d: "M33.6 25.4C36.4 28.4 41 28.6 46.6 27.4C47 32 45 36.6 40.4 37.4C35.8 38 33 33 33.6 25.4Z", ink: "straw" },
    { d: "M42 29.8H46.4V31.2H42Z", ink: "deep" },
    // the hair, and the band that holds it
    { d: "M46.8 15.6C46.2 9.4 40.6 5.6 34.2 5.6C26 5.6 20.8 11.4 20.6 19.4C20.4 26.4 19.6 32 16.6 37.4C21.4 40.2 28.4 40 32.2 36.6C31.4 30.4 32.4 24.4 34.6 18.4Z", ink: "straw" },
    { d: "M21.2 14.4C29 12.6 38 12 46.3 12.8L46.9 16C38 15.2 29 15.8 20.7 17.8Z", ink: "light" },
  ];
  if (arm === "down") all.push({ d: "M38.4 38H44V48.6H38Z", ink: "paper" }, { d: box(37.8, 47.6, 6.6, 5.6, 2.8), ink: "skin" });
  if (arm === "holds") all.push({ d: "M33 37.4L47 39.4L46.2 45L32.2 43.8Z", ink: "paper" }, { d: box(45, 39, 6.2, 6.4, 3), ink: "skin" });
  if (arm === "up") all.push({ d: "M36.4 39.2L52.4 29.2L55.6 34L41 44.4Z", ink: "paper" }, { d: box(52, 26, 6.8, 6.4, 3), ink: "skin" });
  // the clasp, over the sleeve
  return [...all, { d: `${disc(37, 38.3, 2.5)}${disc(37, 38.3, 0.9)}`, ink: "light" }];
}

const standing = ({ lean = 0, ...pose }: Pose = {}): Piece[] => {
  const all = [...boots, ...prince({ arm: "down", ...pose })];
  return [...shield, ...(lean ? put(all, 0, 0, lean, [32, 62]) : all)];
};

const boat: Piece[] = [
  { d: "M-4 49C4 60 58 60 72 46L76 49C66 66 4 68 -8 52Z", ink: "wood" },
  { d: "M-3.4 51.6C10 59.6 56 59.4 71.6 48.4L72.6 50C58 61.6 8 61.6 -5 53Z", ink: "bark" },
  { d: "M72 46C73 40 77 37 81 38C78 41 78 45 76 49Z", ink: "wood" },
  { d: disc(12, 51, 6), ink: "red" },
  { d: disc(12, 51, 2.2), ink: "linen" },
];
const water: Piece = { d: "M-14 61.4q4.5 -3.4 9 0t9 0t9 0t9 0t9 0t9 0t9 0t9 0t9 0t9 0V64H-14Z", ink: "water" };
const oar: Piece[] = moving("hammer", put([{ d: box(-1.2, -16, 2.4, 40, 1.2), ink: "bark" }, { d: box(-3, 16, 6, 11, 2.6), ink: "wood" }], 45, 42, 38));
const cup: Piece = { d: "M-6.4 0H6.4L4.2 8.4H-4.2ZM-1.3 8.4H1.3V12H3.7V13.8H-3.7V12H-1.3Z", ink: "light" };

export const hero: Hero = {
  rests: () => standing(),
  walks: () => standing(),
  sits: () => standing({ lid: 0.1 }),
  // He rowed with all the others, and nobody could tell the prince from them.
  works: () => [...put(prince({ arm: "holds", lid: 0.1 }), 0, -8), ...oar, ...boat, water],
  // "I am coming at you": he always said it before.
  needed: () => [...standing({ arm: "holds", lid: 0.95 }), ...brings(56, 41)],
  done: () => [...standing({ arm: "up", lid: SHUT }), ...put([cup], 56.6, 13.6, 8)],
  spent: () => standing({ lid: 0.05, lean: -5 }),
  // Without a tent, on a piece of felt, with the saddle under his head.
  sleeps: () => [
    { d: box(-16, 61.6, 84, 2.4, 1.2), ink: "deep" },
    { d: "M-12 62C-12.6 53 -10 47 -5.6 46C-3.6 49.4 5 51.4 11 48.6C16 49.6 18.6 55 18.8 62Z", ink: "bark" },
    { d: "M-1 51.4H7V62H-1Z", ink: "steel" },
    ...put([...prince({ lid: SHUT }), { d: box(26, 55, 15, 6, 2.6), ink: "skin" }], 37, 1, -84, [19.4, 56.6]),
    ...moon(70, 8),
  ],
};
