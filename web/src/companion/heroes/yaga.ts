import { box, disc, eye, type Hero, moving, type Piece, put, SHUT } from "../kit";
import { brings, campfire, moon } from "../props";

interface Pose {
  lid?: number;
  arm?: "holds" | "up" | "stirs";
}

/** Her mortar. She sits in it to the waist. */
const mortar: Piece[] = [
  { d: "M8 38.4H46L42.4 56C41.8 60 38 63.8 34 63.8H20C16 63.8 12.2 60 11.6 56Z", ink: "wood" },
  { d: box(5.6, 35.4, 42.8, 5, 2), ink: "bark" },
  { d: "M10 47.4H44.2L43.8 49.6H10.4ZM12 55.4H42.6L42 57.6H12.6Z", ink: "iron" },
];
/** A birch broom, with which she sweeps away behind her what nobody has to know. */
const broom = (x: number, y: number, turn: number): Piece[] =>
  put(
    [
      { d: box(-1.1, -25, 2.2, 32, 1), ink: "bark" },
      { d: "M-1.6 6H1.6L6.4 21L4 19.4L3 23L.6 19.6L-1.4 23.4L-3 19.4L-6.2 21.4Z", ink: "straw" },
      { d: box(-2.4, 5, 4.8, 3.2, 1), ink: "red" },
    ],
    x,
    y,
    turn,
  );

/** The grandmother of the woods. Whoever comes to her politely gets advice, and whoever does not is soup. */
function yaga({ lid = 0.3, arm = "holds" }: Pose = {}): Piece[] {
  const arms: Record<NonNullable<Pose["arm"]>, Piece[]> = {
    holds: [{ d: "M28 30.4L33.6 27.4L47.6 33.4L45 39.4Z", ink: "moss" }, { d: disc(47.2, 36.6, 2.7), ink: "skin" }],
    stirs: [{ d: "M28 32L32.4 26L60.4 23L61 29Z", ink: "moss" }, { d: disc(62.6, 25.4, 2.7), ink: "skin" }],
    up: [{ d: "M27 33L31 26.6L45 14.6L49.4 19.6L34 36Z", ink: "moss" }, { d: disc(48.4, 15.8, 2.7), ink: "skin" }],
  };
  return [
    { d: "M13.6 40C12.6 30 19 24.4 27 24.4C35 24.4 40 30 40.6 40Z", ink: "moss" },
    { d: "M15.8 27.4C20 23.6 33 23.4 37.6 27.6L34 33.4C28 31.6 22 32 18 34Z", ink: "bone" },
    // a nose that came first, and a face behind it
    { d: `M20 9H35.4V13.4L42.6 18.2Q45.4 20.6 44.2 23.4Q42.8 25 41 23L36.4 19.4V21.4L38.6 23.2L36 26.4Q34 28.4 30 28H25Q20 27 20 21Z${eye(32.6, 13.6, lid, 1.8)}`, ink: "skin" },
    { d: "M31.4 23.6H37.4V24.8H36.2V26.8H34.8V24.8H31.4Z", ink: "bone" },
    { d: disc(28.6, 19.8, 1.9), ink: "red", isPale: true },
    { d: disc(41.2, 18.4, 0.9), ink: "bark" },
    { d: "M34.4 10.2L30 9.4L35 6.4L36.4 10.4Z", ink: "smoke" },
    // the kerchief, with its two ends on the top of her head like ears
    { d: "M36 9.6C34 3.4 28 0.6 22.4 2.4C15.4 4.8 13.4 13 15 20.4C16 25 19.4 28.4 24.4 29.4L25.4 26C22.4 23 21.6 18.4 22.6 14.4C24.4 11 30 9.4 36 9.6Z", ink: "red" },
    { d: "M25.4 3.4L20 -4.4L27.4 -0.6L31 -5.6L31.8 2.4Z", ink: "red" },
    { d: `${disc(20, 9, 1.3)}${disc(26.4, 5.4, 1.3)}${disc(18.6, 16, 1.3)}`, ink: "linen" },
    ...arms[arm],
  ];
}

const pot: Piece[] = [
  { d: "M60 44.4H84.6C86 52 84 58 79 58H65.6C60.6 58 58.6 52 60 44.4Z", ink: "iron" },
  { d: box(57.8, 42.6, 29, 3.4, 1.6), ink: "steel" },
];
const ladle: Piece[] = moving("hammer", put([{ d: box(-1, -16, 2, 26, 0.9), ink: "wood" }], 69, 36, -24));
const steam: Piece[] = moving("smoke", [{ d: disc(77, 36, 2.6), ink: "smoke" }, { d: disc(81, 29, 1.9), ink: "smoke" }, { d: disc(78.6, 23, 1.3), ink: "smoke" }]);
const wind: Piece = { d: "M-14 34H-4V35.4H-14ZM-17 44H-5V45.4H-17ZM-12 54H-3V55.4H-12Z", ink: "smoke" };
const mended: Piece = { d: "M27 38.4L30 45L26.4 49L30.4 55L27 63.8H28.8L32.6 55L28.8 49L32.4 45L29 38.4Z", ink: "bark" };

export const hero: Hero = {
  rests: () => [...yaga(), ...broom(48.6, 38, 8), ...mortar],
  // She flies low, and sweeps.
  walks: () => [wind, ...moving("hop", put([...yaga(), ...mortar], 0, -7)), ...moving("tail", broom(2, 36, 52))],
  sits: () => [...put(yaga({ lid: 0.1 }).slice(0, -2), 0, 9), ...mortar, ...broom(56, 40, 0)],
  works: () => [...campfire.map((piece): Piece => ({ ...piece, turn: `translate(0.4 9.4) scale(1 .85)${piece.turn ? ` ${piece.turn}` : ""}` })), ...steam, ...ladle, ...pot, ...yaga({ lid: 0.1, arm: "stirs" }), ...mortar],
  needed: () => [...yaga({ lid: 0.95 }), ...mortar, ...brings(57, 32)],
  done: () => [...moving("letter", broom(65, 3, 60)), ...yaga({ lid: SHUT, arm: "up" }), ...mortar],
  // It has cracked, and the broom has lost its hair.
  spent: () => [
    ...put(yaga({ lid: 0.05 }), 0, 1.6),
    ...mortar,
    mended,
    ...put([{ d: box(-1.1, -25, 2.2, 32, 1), ink: "bark" }, { d: box(-2.4, 5, 4.8, 3.2, 1), ink: "red" }, { d: "M-1.4 8H1.4L2 15.4L.4 12.4L-1.6 15Z", ink: "straw" }], 56, 45, 6),
    { d: "M64 63.8l3-1.4 5 .4 3-1.2 1 2.2ZM80 63.8l3-1.6 3.6 1.6Z", ink: "straw" },
  ],
  // Only her nose looks out.
  sleeps: () => [...put(yaga({ lid: SHUT }).slice(0, -2), 0, 17.6), ...mortar, ...broom(56, 40, 0), ...moon(70, 8)],
};
