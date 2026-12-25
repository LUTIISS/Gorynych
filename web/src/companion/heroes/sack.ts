import { box, disc, eye, type Hero, moving, type Piece, put, SHUT } from "../kit";
import { brings, moon } from "../props";

/*
 * Two from the sack. Somebody says a word, they jump out and do the work, and at another word they are gone again. Nobody has ever been able to tell one
 * from the other.
 */

/** Burlap, with a patch, and tied with a red string. Its mouth is at 27, from 20 to 46. */
const cloth: Piece[] = [
  { d: "M21 30C12 38 7 50 9.6 60.4Q10.4 63.8 14 63.8H52Q55.6 63.8 56.4 60.4C59 50 54 38 45 30Z", ink: "straw" },
  { d: "M36 47.4L47.6 45.4L49.4 56L37.8 58Z", ink: "wood" },
  { d: "M38.6 49.2L41 48.8V49.8L38.8 50.2ZM43.4 48.4L45.8 48V49L43.6 49.4ZM39.8 55.4L42.2 55V56L40 56.4ZM44.6 54.6L47 54.2V55.2L44.8 55.6Z", ink: "bone" },
];
const tied: Piece[] = [
  { d: "M22 17.6L26.4 21.6L29.4 16L33 21.2L36.6 16L39.6 21.6L44 17.6L42.4 29.6H23.6Z", ink: "straw" },
  { d: box(21.4, 27.4, 23.2, 3.8, 1.8), ink: "red" },
  { d: "M44 28.6C49 27 52.6 29.4 53.6 33L51.4 33.6C50.6 31.4 48.4 30.4 44.6 31.2ZM43.6 30.4C47 32.6 48 35.4 47 38.6L44.8 38C45.4 35.6 44.8 33.8 42.6 32.4Z", ink: "red" },
];
/** Open: who is inside looks out between its edges. */
const behind: Piece = { d: "M14 30.4C17 25 49 25 52 30.4V38H14Z", ink: "bark" };
const wide: Piece = { d: "M14 31C8 40 7 50 9.6 60.4Q10.4 63.8 14 63.8H52Q55.6 63.8 56.4 60.4C59 50 58 40 52 31Z", ink: "straw" };
const edge: Piece = { d: "M12 30.4C18 36 48 36 54 30.4L55 35C48.4 40.4 17.6 40.4 11 35Z", ink: "bone" };

/** One of the two, down to his belt. His feet would be at 0, his nose is to the right. */
const bust = (lid: number): Piece[] => [
  { d: "M-9 -30C-5 -32 4 -32 7.4 -30L9.6 -13H-10.6Z", ink: "red" },
  { d: `M-7 -48H7.4V-41.4L11 -38.6L7.4 -36.8V-34.6A3 3 0 0 1 4.4 -31.6H-4Q-7 -31.6 -7 -34.6Z${eye(3.8, -41.8, lid, 1.6)}`, ink: "skin" },
  { d: "M4 -36H7.4V-34.8H4Z", ink: "deep" },
  { d: "M-9.4 -45C-9 -52.6 7 -53.4 8.6 -46.4L2.6 -46.6L0.4 -44.6V-39.6H-8Z", ink: "bark" },
];
const legs: Piece[] = [
  { d: "M-7.6 -14h6.6v11h2.4A2.8 2.8 0 0 1 4.2 -0.2H-7.6Z", ink: "bark", part: "left" },
  { d: "M1.4 -14h6.6v11h2.4A2.8 2.8 0 0 1 13.2 -0.2H1.4Z", ink: "bark", part: "right" },
];
const belt: Piece = { d: box(-10.9, -17, 20.8, 3, 0.6), ink: "bone" };
type Arm = "forward" | "up" | "down";
const arms: Record<Arm, Piece[]> = {
  down: [{ d: "M-4 -28H3.4V-15.4A3.7 3.7 0 0 1 -4 -15.4Z", ink: "deep" }],
  forward: [{ d: "M-3.4 -28.6L3 -29.6L15.6 -21.6L12.4 -16.4L-3 -21Z", ink: "deep" }, { d: disc(15, -18.4, 2.5), ink: "skin" }],
  up: [{ d: "M-4 -26L1 -30.6L12 -46L16.8 -42.6L5 -24Z", ink: "deep" }, { d: disc(15.4, -46, 2.6), ink: "skin" }],
};
const fellow = (x: number, y: number, { lid = 0.3, arm = "down" as Arm, faces = 1 as 1 | -1 } = {}): Piece[] => {
  const way = `translate(${x} ${y}) scale(${faces} 1)`;
  return [...legs, ...bust(lid), belt, ...arms[arm]].map((piece) => ({ ...piece, turn: way }));
};
/** Only their heads: the sack is before the rest. */
const heads = (lid: number, high: number): Piece[] => [...put(bust(lid), 23, high), ...put(bust(lid), 41, high + 1.6)];

/** The string is loose, and in the dark there are two eyes and two eyes. */
const peeking = (lid: number): Piece[] => [
  { d: "M17.6 31L19.4 17.4C26 12.6 40 12.6 46.6 17.4L48.4 31Z", ink: "bark" },
  { d: `${eye(25.4, 22.4, lid, 1.9)}${eye(30.8, 22.4, lid, 1.9)}${eye(37, 23.4, lid, 1.9)}${eye(42.4, 23.4, lid, 1.9)}`, ink: "linen" },
  { d: "M16.4 29L15.6 17.6L20.4 20.4L24 13.6L20.8 27.6H45.2L42 13.6L45.6 20.4L50.4 17.6L49.6 29L47 32.6H19Z", ink: "straw" },
  ...tied.slice(1),
];

/** A saw that needs two, and two who need no saying which of them pulls. */
const saw: Piece[] = moving("hammer", [
  { d: `M15 43H59V46.6${Array.from({ length: 11 }, (_, tooth) => `L${57 - 4 * tooth} 49L${55 - 4 * tooth} 46.6`).join("")}Z`, ink: "steel" },
  { d: `${box(13.4, 38.6, 2.8, 9, 1.2)}${box(57.8, 38.6, 2.8, 9, 1.2)}`, ink: "wood" },
]);
const trunk: Piece[] = [
  { d: "M24 63.8L30.6 51H34L27.4 63.8ZM50 63.8L43.4 51H40L46.6 63.8Z", ink: "bark" },
  { d: disc(37, 52.4, 6.4), ink: "wood" },
  { d: `${disc(37, 52.4, 4.2)}${disc(37, 52.4, 2.6)}`, ink: "straw" },
];
const dust: Piece[] = moving("sparks", [{ d: "M33 61.4l1.4 1L36 60.4l1 1.8L39 60.8l.6 3H32.4Z", ink: "straw" }]);

/** Turned over and shaken out, and only a moth was in it. */
const empty: Piece[] = [
  { d: "M4 63.8C1 58.4 7 54.4 14 56.4C19 50.6 27 51.6 31 55C37 51 46 52 49 56.6C56 55 62 59 59.6 63.8Z", ink: "straw" },
  { d: "M22 57.4L32 56.8L32.6 63.8H22.4Z", ink: "wood" },
  { d: "M59 63.8C60 58 54 57 51 60C49 62 51 63.8 53 63.8ZM56.4 63C55 62.8 54 62.4 54.6 61.4C55.6 60.4 57.4 60.8 57 63Z", ink: "bone" },
  { d: "M62 62C66 60 69 64 73 62C76 60.4 78 61 80 62.4V63.8C77 62.6 75.6 62.4 73.6 63.4C69 65 66 61.8 62.4 63.6Z", ink: "red" },
  ...put([{ d: "M0 0C-4 -5.6 -9.4 -5.6 -8.6 -1.4C-8 1.4 -3.4 1.6 0 0C3.4 1.6 8 1.4 8.6 -1.4C9.4 -5.6 4 -5.6 0 0Z", ink: "smoke" }, { d: box(-0.8, -1.8, 1.6, 5.4, 0.8), ink: "fur" }], 36, 36, 16),
];
/** A boot of somebody who lies on his back. */
const boot = (x: number, y: number): Piece => ({ d: `M${x - 12} ${y - 5.4}H${x - 3}V${y - 9.4}A2.8 2.8 0 0 1 ${x + 2.6} ${y - 9.4}V${y}H${x - 12}Z`, ink: "bark" });

export const hero: Hero = {
  rests: () => [...cloth, ...peeking(0.3)],
  walks: () => moving("hop", [...cloth, ...tied]),
  // They have put their heads out, and listen to what is wanted this time.
  sits: () => [behind, ...heads(0.1, 63), wide, ...cloth.slice(1), edge],
  works: () => [...trunk, ...dust, ...saw, ...fellow(1, 64, { lid: 0.1, arm: "forward" }), ...fellow(73, 64, { lid: 0.1, arm: "forward", faces: -1 })],
  needed: () => [behind, ...heads(0.95, 60), wide, ...cloth.slice(1), edge, ...brings(66, 34)],
  done: () => [
    ...fellow(10, 64, { lid: SHUT, arm: "up" }),
    ...fellow(56, 64, { lid: SHUT, arm: "up" }),
    // Folded, with the string around it
    ...put([{ d: "M-9 -1.6Q-9.6 -5 -5 -5.4L6 -6Q9.6 -5.6 9 -1.4Q8.6 0 6 0H-6Q-8.6 0 -9 -1.6Z", ink: "straw" }, { d: box(-2, -6, 3.2, 6, 0.6), ink: "red" }], 34, 63.8),
    ...moving("letter", [{ d: "M34 13l1.6 4 4 1.6-4 1.6L34 24.2l-1.6-4-4-1.6 4-1.6Z", ink: "linen" }]),
  ],
  spent: () => empty,
  // Only their feet have found no room in it.
  sleeps: () => [
    boot(66, 56.4),
    boot(72, 60),
    boot(64, 63.8),
    boot(70, 63.8),
    { d: "M-8 63.8C-13 49 2 37.4 22 38C38 38.4 52 44 54.6 50V60C53 62.8 50 63.8 47 63.8Z", ink: "straw" },
    { d: "M10 47L21.4 45.4L22.8 56.4L11.4 58Z", ink: "wood" },
    { d: box(50.6, 48.6, 4, 13.6, 1.8), ink: "red" },
    ...moon(68, 8),
  ],
};
