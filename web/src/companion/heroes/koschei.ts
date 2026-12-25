import { box, disc, eye, type Hero, moving, type Piece, press, put, SHUT } from "../kit";
import { brings, moon } from "../props";

interface Pose {
  lid?: number;
  arm?: "down" | "holds" | "up";
  isAskew?: boolean;
}

/** Koschei, whom nobody has ever ended. He pines over his gold, and here that is what is left of the limits. */
function koschei({ lid = 0.3, arm = "down", isAskew = false }: Pose = {}): Piece[] {
  const arms: Record<NonNullable<Pose["arm"]>, Piece[]> = {
    down: [{ d: "M30 31H34.4V47.4A2.2 2.2 0 0 1 30 47.4Z", ink: "iron" }, { d: "M30.2 48h4v2.6l-1 3h-.9v-2.6h-.5v2.6h-.9v-2.6h-.4Z", ink: "bone" }],
    holds: [{ d: "M29.6 32.4L34 30.6L46 39.4L43.4 43.2Z", ink: "iron" }, { d: "M44.4 39.4L49.4 40.4L51.6 42.4L50.8 43.2L48.4 42.2L50.2 44.6L49.2 45.2L46.4 43.6L44 43.8Z", ink: "bone" }],
    up: [{ d: "M30 37L33.6 30.6L44.6 18.4L48.2 21.6L35 38.4Z", ink: "iron" }, { d: "M45 19.6L45.4 14.4L46.6 14.2L47.2 17L49 13.6L50.2 14.2L49.2 18L51.6 16.4L52.2 17.4L48.8 21.4Z", ink: "bone" }],
  };
  const crown: Piece = { d: "M25.4 8.6L23.4 -1.6L28.4 3.4L31 -3.4L34 2.8L38.8 -2.6L38 8.2Z", ink: "straw" };
  return [
    // a cloak that was made for a stouter man
    { d: "M25 27.4C14.6 33 11.6 49 9 63.8H28Z", ink: "deep" },
    { d: "M25.4 54h3.6v7.2h3.8a2.4 2.4 0 0 1 2.4 2.4v.4H25.4Z", ink: "iron", part: "left" },
    { d: "M32 54h3.6v7.2h3.8a2.4 2.4 0 0 1 2.4 2.4v.4H32Z", ink: "iron", part: "right" },
    { d: "M24.4 27H37.4L39 55H22.6Z", ink: "steel" },
    { d: "M27 32.4H37.7L37.8 34H26.9ZM26.8 36.8H38L38.1 38.4H26.7ZM26.6 41.2H38.2L38.3 42.8H26.5Z", ink: "iron" },
    { d: "M22.9 47.4H38.6L38.8 50H22.7Z", ink: "bark" },
    { d: `M24 13C24 8.4 27 6.6 31 6.6C36 6.6 39.4 9 39.4 14V16.6L43 19.8L39.8 21.4V24.2H36.8V27.6H29.4V22.6C26 21.4 24 18.4 24 13Z${eye(35.6, 15, lid, 2)}`, ink: "bone" },
    { d: "M33.8 24.2H39.8V25.2H38.4V27.2H37.6V25.2H36.2V27.2H35.4V25.2H33.8Z", ink: "bark" },
    ...(isAskew ? put([crown], 3, 1.6, 21, [31, 6]) : [crown]),
    ...arms[arm],
  ];
}

const coin = (x: number, y: number): Piece[] => [
  { d: disc(x, y, 2.6), ink: "straw" },
  { d: disc(x, y, 1.5), ink: "light" },
];
const X = 47;
const chest: Piece[] = [
  { d: box(X, 48.6, 27, 15.2, 1), ink: "wood" },
  { d: `${box(X + 3, 48.6, 2.4, 15.2)}${box(X + 21.6, 48.6, 2.4, 15.2)}${box(X, 52.4, 27, 1.8)}`, ink: "iron" },
  { d: box(X + 11.4, 50.4, 4.4, 5.4, 0.8), ink: "steel" },
];
const lid = (isOpen: boolean): Piece[] =>
  isOpen
    ? [{ d: `M${X} 48.6L${X + 2.4} 34.6H${X + 24.6}L${X + 27} 48.6Z`, ink: "bark" }]
    : [
        { d: `M${X - 1} 49.4V46.6A7 7 0 0 1 ${X + 6} 39.6H${X + 21}A7 7 0 0 1 ${X + 28} 46.6V49.4Z`, ink: "wood" },
        { d: `M${X + 3} 40.4H${X + 5.4}V49.4H${X + 3}ZM${X + 21.6} 40.4H${X + 24}V49.4H${X + 21.6}Z`, ink: "iron" },
      ];
const gold: Piece[] = [
  { d: `M${X + 1.6} 49.4C${X + 4} 43.6 ${X + 8} 42.4 ${X + 12} 43C${X + 16} 39.6 ${X + 23} 42 ${X + 25.4} 49.4Z`, ink: "straw" },
  { d: `${disc(X + 7.4, 46.4, 1.5)}${disc(X + 13.4, 45.2, 1.5)}${disc(X + 19, 46.2, 1.5)}`, ink: "light" },
];
/** He counts on it how much is left, and moves one bead after the other. */
const abacus: Piece[] = put(
  [
    { d: `${box(-10, -8, 20, 16, 1)}${box(-8.4, -6.4, 16.8, 12.8)}`, ink: "wood" },
    { d: "M-8.4 -3.8H8.4V-3H-8.4ZM-8.4 -.4H8.4V.4H-8.4ZM-8.4 3H8.4V3.8H-8.4Z", ink: "steel" },
    { d: `${disc(-6.4, -3.4, 1.5)}${disc(-3.2, -3.4, 1.5)}${disc(-6.4, 3.4, 1.5)}${disc(3.6, 3.4, 1.5)}${disc(6.6, 3.4, 1.5)}`, ink: "red" },
    ...moving("hammer", [{ d: `${disc(-1, 0, 1.5)}${disc(2.2, 0, 1.5)}`, ink: "bark" }]),
  ],
  62,
  31,
  6,
);
const web: Piece = { d: `M${X + 1} 48.6C${X + 6} 46.6 ${X + 8} 43 ${X + 9} 37L${X + 9.8} 37C${X + 9} 44 ${X + 6.6} 47.4 ${X + 1} 49.4ZM${X + 1} 48.6L${X + 14} 39.6L${X + 14.4} 40.2L${X + 1.4} 49.2ZM${X + 5} 49.2C${X + 10} 47.6 ${X + 13} 44 ${X + 14.4} 40L${X + 15.2} 40.2C${X + 14} 45 ${X + 10.6} 48.6 ${X + 5} 50Z`, ink: "smoke" };

export const hero: Hero = {
  rests: () => [...lid(true), ...gold, ...chest, ...koschei()],
  walks: () => koschei(),
  sits: () => [...lid(true), ...gold, ...chest, ...press(koschei({ lid: 0.1, arm: "holds" }), 0.88)],
  works: () => [...lid(true), ...gold, ...chest, ...abacus, ...koschei({ lid: 0.1, arm: "holds" })],
  needed: () => [...lid(false), ...chest, ...koschei({ lid: 0.95, arm: "holds" }), ...brings(56, 34)],
  done: () => [...lid(true), ...gold, ...chest, ...koschei({ lid: SHUT, arm: "up" }), ...moving("letter", [...coin(56, 8), ...coin(63, 17)])],
  // Nothing is left, and somebody has already moved in.
  spent: () => [...lid(true), ...chest, web, ...koschei({ lid: 0.05, isAskew: true }), { d: `M${X + 20.4} 44.4H${X + 21}V34.6H${X + 20.4}Z${disc(X + 20.7, 46, 1.7)}`, ink: "iron" }],
  // On the lid, so that nobody comes to it at night.
  sleeps: () => [
    ...lid(false),
    ...chest,
    ...put(koschei({ lid: SHUT }).filter(({ part }) => !part), 20, -14.6),
    ...moon(80, 4),
  ],
};
