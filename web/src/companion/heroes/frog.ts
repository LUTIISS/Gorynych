import { box, disc, eye, type Hero, moving, type Piece, put, SHUT } from "../kit";
import { brings, moon } from "../props";

interface Pose {
  lid?: number;
  leaps?: boolean;
  isOpen?: boolean;
  /** On her head, over one eye when she sleeps, and on the ground when she has nothing left. */
  crown?: "on" | "slid" | "off";
}

const crown: Piece[] = [
  { d: "M-7.6 0L-9.4 -10.8L-4 -6.4L0 -13L4 -6.4L9.4 -10.8L7.6 0Z", ink: "light" },
  { d: disc(0, -3.1, 1.9), ink: "red" },
];
const places = { on: [46, 24.4, 0], slid: [48.6, 29, 24], off: [67, 56.5, 80.5] } as const;

/** The frog princess. Morning is wiser than evening: she does it while you sleep. */
function frog({ lid = 0.3, leaps = false, isOpen = false, crown: place = "on" }: Pose = {}): Piece[] {
  const [x, y, turn] = places[place];
  const hind = leaps ? "M20 50C10 52 4 58 0 66L9 66.4C14 60.4 20 58 27 57Z" : "M13 63.6C9 56 13 45.6 23 44C30 43 34 50 31 57L36 61.4V64H13Z";
  const mouth = isOpen ? "M41 41.4L57.4 38.6L56.4 45.4Z" : "M41 41.4C47 42.8 53 41.6 57.4 38.8V40.6C53 43.4 47 44.6 41 43.2Z";
  const all: Piece[] = [
    { d: hind, ink: "moss" },
    { d: "M16 58C12.4 46 20 32.6 34 30L38.6 30.4V35.6H54.2C55.6 36.4 56.6 37.6 57 39C58.6 45.4 52 49.6 46 51.6C41.6 53 40 57.4 39.6 61H20C18 60.6 16.8 60 16 58Z", ink: "frog" },
    { d: "M40 46H46.4V60H50.4A3 3 0 0 1 53.4 63V64H40Z", ink: "frog" },
    { d: "M44 52.6C49 50.4 55.6 47 57 41.6C51 45.6 44 46.4 37.6 45.6L38 47.4C42 48.6 45 50 44 52.6Z", ink: "straw", isPale: true },
    // the eye stands out on top
    { d: `M38 31.6A8 8 0 0 1 54 31.6V36H38Z${eye(47, 31, lid, 3)}`, ink: "frog" },
    { d: mouth, ink: "moss" },
    ...put(crown, x, y, turn),
  ];
  return leaps ? put(all, 0, -12, -12, [32, 50]) : all;
}

const cloth: Piece[] = [
  { d: "M55 50C62 46 70 52 78 49V63.8H54Z", ink: "red" },
  { d: "M54.6 54.6H78V56.4H54.4ZM54.2 59.4H78V61.2H54Z", ink: "light" },
];
const needle: Piece[] = moving("hammer", put([{ d: box(-0.9, -13, 1.8, 20, 0.9), ink: "steel" }], 56, 48, 34));
const stars: Piece = { d: "M20 6l1.6 4 4 1.6-4 1.6L20 17.2l-1.6-4-4-1.6 4-1.6ZM66 2l1.2 3 3 1.2-3 1.2L66 10.4l-1.2-3-3-1.2 3-1.2Z", ink: "light", part: "letter" };

export const hero: Hero = {
  rests: () => frog(),
  walks: () => moving("hop", frog()),
  sits: () => frog({ lid: 0.1 }),
  works: () => [...cloth, ...frog({ lid: 0.1 }), ...needle],
  needed: () => [...frog({ lid: 0.95, isOpen: true }), ...brings(62, 41, 6)],
  done: () => [...frog({ leaps: true, lid: SHUT }), stars],
  spent: () => frog({ lid: 0.05, crown: "off" }),
  sleeps: () => [{ d: "M0 60.4C12 56.4 54 56.4 66 60.4L58 63.8H8Z", ink: "moss" }, ...put(frog({ lid: SHUT, crown: "slid" }), 0, -3), ...moon(72, 6)],
};
