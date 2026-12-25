import { box, disc, eye, type Hero, moving, type Piece, press, put, SHUT } from "../kit";
import { brings, flake, moon } from "../props";

interface Pose {
  lid?: number;
  arm?: "down" | "holds" | "up";
}

const face = (lid: number): Piece[] => [
  { d: `M27.6 32V15.6H45V21.4L47.8 24L45 25.8V32Z${eye(40.4, 21.4, lid)}`, ink: "skin" },
  { d: disc(36.4, 26.6, 2), ink: "red", isPale: true },
  { d: "M41.4 27.8H45V29.2H41.4Z", ink: "red" },
  // hair, and the tall white headdress over it
  { d: "M45.4 15.4C41 13.6 35.6 14 32.6 17C29.8 20.4 29.4 25 30.6 30.2L26 32C23.4 28 22.4 24 22.8 19.4C23.2 15 25 12.6 27 11.6H44Z", ink: "wood" },
  { d: "M25.6 14.8C26.4 6 32.6 -1 37.4 -3C42.4 -.4 47 6.6 47.2 14.6C40.4 11.6 32.6 11.8 25.6 14.8Z", ink: "linen" },
  { d: `${disc(30.4, 9.6, 1.1)}${disc(33.6, 5, 1.1)}${disc(37.4, 1.8, 1.1)}${disc(41, 4.8, 1.1)}${disc(43.8, 9.4, 1.1)}`, ink: "red" },
];

/** The Snow Maiden: a white coat, a braid, and a headdress with red beads. In the tale she melts when it gets too hot. */
function maiden({ lid = 0.3, arm = "down" }: Pose = {}): Piece[] {
  const all: Piece[] = [
    { d: "M25 56h6.2v5.4h2a2.4 2.4 0 0 1 2.4 2.4v.2H25Z", ink: "red", part: "left" },
    { d: "M35 56h6.2v5.4h2a2.4 2.4 0 0 1 2.4 2.4v.2H35Z", ink: "red", part: "right" },
    { d: "M25 32H41C45 41 47.6 50 48.8 58.4H16.4C17.8 50 20.6 41 25 32Z", ink: "linen" },
    // silver along the front and the hem, with a row of red stitches
    { d: "M36.4 34H40L43.4 54H39.4Z", ink: "steel" },
    { d: "M17.2 53.6H48L48.8 58.8H16.3Z", ink: "steel" },
    { d: [20.4, 26.4, 32.4, 38.4, 44.4].map((x) => `M${x} 54.6l1.5 1.6-1.5 1.6-1.5-1.6Z`).join(""), ink: "red" },
    ...face(lid),
    // the braid over her back, with a ribbon
    { d: "M24.4 26C18 30 14.6 38 14.2 46.6C14.1 49.8 17.6 50.2 18.5 47.4C20.2 41.4 22.8 36.8 28 33.4Z", ink: "wood" },
    { d: box(12.8, 45.4, 7, 2.6, 1), ink: "red" },
  ];
  if (arm === "down") all.push({ d: "M33.4 36H39V46.6H33Z", ink: "paper" }, { d: box(32.8, 45.6, 6.6, 5.8, 2.8), ink: "red" });
  if (arm === "holds") all.push({ d: "M31 36L47 38L46.2 43.6L30.2 42.4Z", ink: "paper" }, { d: box(45, 37.6, 6.4, 6.6, 3), ink: "red" });
  if (arm === "up") all.push({ d: "M32.6 38.4L47 26L50.8 30.4L37.4 42.8Z", ink: "paper" }, { d: box(46.6, 21.8, 6.6, 6.6, 3), ink: "red" });
  return all;
}

/** She cuts them out of paper, no two the same. */
const scissors: Piece[] = moving(
  "hammer",
  put([{ d: "M-.9 -13H.9V0H-.9Z", ink: "steel" }, { d: "M-.9 -13L4.6 -1L3 -.2L-2 -11Z", ink: "steel" }, { d: `${disc(-1.6, 2, 2.6)}${disc(-1.6, 2, 1.3)}`, ink: "red" }, { d: `${disc(4, 2, 2.6)}${disc(4, 2, 1.3)}`, ink: "red" }], 50, 41, 62),
);
const cut: Piece[] = [...flake(68, 32, 9), ...flake(60, 60, 3.4), ...flake(74, 60.4, 3), ...flake(83, 59.6, 3.8)];

export const hero: Hero = {
  rests: () => maiden(),
  walks: () => maiden(),
  sits: () => maiden({ lid: 0.1 }),
  works: () => [...cut, ...maiden({ arm: "holds", lid: 0.1 }), ...scissors],
  needed: () => [...maiden({ arm: "holds", lid: 0.95 }), ...brings(56, 40)],
  done: () => [...maiden({ arm: "up", lid: SHUT }), ...moving("letter", [...flake(62, 12, 6.4), ...flake(76, 24, 4.4), ...flake(8, 16, 5), ...flake(66, 38, 3.4)])],
  // It was a bit too hot.
  spent: () => [{ d: "M2 63.8C8 59.4 54 59 64 63.8Z", ink: "water" }, ...press(maiden({ lid: 0.05 }), 0.93), { d: "M55 44q-2.4 3.4 0 4.8q2.4 -1.4 0 -4.8ZM9 50q-2 3 0 4.2q2 -1.2 0 -4.2Z", ink: "water" }],
  // In a snowdrift, where it is cool.
  sleeps: () => [...put(face(SHUT), 0, 25), { d: "M-10 63.8C0 52 14 48.4 26 51C38 53.6 46 50 56 52.4C66 54.6 74 59 80 63.8Z", ink: "linen" }, ...moon(70, 10)],
};
