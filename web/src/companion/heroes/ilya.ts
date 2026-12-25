import { box, eye, type Hero, moving, type Piece, put, SHUT } from "../kit";
import { anvil, brings, hammer, mug, sparks, stove } from "../props";

interface Pose {
  lid?: number;
  arm?: "down" | "up" | "holds";
}

/** Ilya Muromets: a helmet with a point, a beard as broad as he is, a red cloak. He lay on a stove for thirty-three years. */
function ilya({ lid = 0.3, arm = "down" }: Pose = {}): Piece[] {
  const all: Piece[] = [
    // the cloak behind him, and the boots
    { d: "M20 30C13 38 11 49 10 57.5L19 58L30 34Z", ink: "deep" },
    { d: "M21 54h7.4v7h2a2.6 2.6 0 0 1 2.6 2.6v.4H21Z", ink: "bark", part: "left" },
    { d: "M35 54h7.4v7h2a2.6 2.6 0 0 1 2.6 2.6v.4H35Z", ink: "bark", part: "right" },
    // the kaftan with a golden belt
    { d: "M20.5 32H44.5L47.5 58H18Z", ink: "red" },
    { d: "M18.9 50.4H46.7L47.2 54.6H18.4Z", ink: "straw" },
    { d: `M23.5 20H46V24.2L49.6 26.6L46 28.6V33H23.5Z${eye(41, 24.4, lid)}`, ink: "skin" },
    // the beard and the mouth
    { d: "M22.5 26.5C27 29.8 33 30.4 37 28.8H47.5C48.6 36 45.5 44.5 38 47.5C29 47.6 22 40 22.5 26.5Z", ink: "straw" },
    { d: "M41.4 31.6H47.2V33.2H41.4Z", ink: "deep" },
    // the helmet
    { d: "M21.5 21.5C21.5 13.5 28 9.6 33.6 6L34.6 1.5L35.6 6C41.6 9.6 47.6 13.5 47.6 21.5Z", ink: "steel" },
    { d: "M20.4 19.6H48.8V23H45.6V26.4H42.9V23H20.4Z", ink: "iron" },
  ];
  if (arm === "down") return [...all, { d: "M21.5 33.5H29V47.5A3.7 3.7 0 0 1 21.6 47.5Z", ink: "deep" }, { d: box(21.6, 45.6, 7.4, 6, 3), ink: "skin" }];
  if (arm === "holds") return [...all, { d: "M25 36L44 39.2L43 45L23 42.4Z", ink: "deep" }, { d: box(42.5, 38.6, 6.4, 6.6, 3), ink: "skin" }];
  return [...all, { d: "M22 34L14.5 21L20 17.6L29.5 32Z", ink: "deep" }, ...put(hammer, 16, 13.6), { d: box(12.6, 14.6, 7, 6.4, 3), ink: "skin" }];
}

/** On his back, beard up, boots off. */
const asleep: Piece[] = put(
  [
    { d: "M-2 33.4C4 25.6 24 25 34 27.4L35 33.4Z", ink: "red" },
    { d: "M24 33.4L26 26.4L38 25.6V33.4Z", ink: "deep" },
    { d: `M-13 33.2V24.4H-2V33.2Z${eye(-7.4, 28.6, SHUT)}`, ink: "skin" },
    { d: "M-4.4 33.2C-3 24 1.6 19.4 7.4 17.6C10.4 23.6 9.4 29.6 4.6 33.2Z", ink: "straw" },
    { d: "M-12.4 33.4C-19 32.6 -21.6 28.8 -23 28.8L-19 28C-19 23.6 -16.4 21.8 -12.4 21.6Z", ink: "steel" },
    { d: box(36.6, 25.4, 5.4, 8, 2), ink: "skin" },
  ],
  20,
  -1.4,
);

export const hero: Hero = {
  rests: () => ilya(),
  walks: () => ilya(),
  sits: () => ilya({ lid: 0.1 }),
  works: () => [...anvil, ...ilya({ arm: "holds", lid: 0.1 }), ...moving("hammer", put(hammer, 50, 41, 74)), ...sparks],
  needed: () => [...ilya({ arm: "holds", lid: 0.95 }), ...brings(53, 40.6)],
  done: () => ilya({ arm: "up", lid: SHUT }),
  // Nothing is left in it.
  spent: () => [...ilya({ arm: "holds", lid: 0.05 }), ...put(mug, 51.6, 42.6, 172)],
  sleeps: () => [...stove, ...asleep],
};
