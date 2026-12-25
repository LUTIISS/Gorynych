import { box, disc, eye, type Hero, moving, type Piece, press, put, SHUT } from "../kit";
import { brings, flake, moon, present } from "../props";

interface Pose {
  lid?: number;
  /** What is in his hand, and whether that is up. */
  arm?: "holds" | "up";
  /** Over his eyes when he sleeps. */
  isHatDown?: boolean;
}

/** Father Frost: a coat to the ground, a beard to the belt, and a sack for everybody. Once a year, but for all of them at once. */
function frost({ lid = 0.3, arm = "holds", isHatDown = false }: Pose = {}): Piece[] {
  const hat = isHatDown ? 6.4 : 0;
  const all: Piece[] = [
    // boots of felt
    { d: "M23 57h7.4v4.4h2.4a2.4 2.4 0 0 1 2.4 2.4v.2H23Z", ink: "smoke", part: "left" },
    { d: "M35 57h7.4v4.4h2.4a2.4 2.4 0 0 1 2.4 2.4v.2H35Z", ink: "smoke", part: "right" },
    // the coat with its white fur and a green belt
    { d: "M23 29H42C45.6 38 47.8 48 48.6 58H16.6C17.4 48 19 38 23 29Z", ink: "red" },
    { d: "M37.4 34H42.4L45.6 56H40.4Z", ink: "linen" },
    { d: "M18.6 45.6H47L47.4 48.8H18.2Z", ink: "moss" },
    { d: box(15.4, 55, 34.4, 5.2, 2.4), ink: "linen" },
    { d: `M28 31V15H46V20.6L48 22.6L46 25.4V31Z${eye(41, 20.4, lid)}`, ink: "skin" },
    { d: disc(47.8, 22.8, 2.2), ink: "red" },
    // the beard, and the mouth in it
    { d: "M27 21.6C31 26 38 27.4 47 25.4C50 33 48 43.6 40.6 50C32 46 25.6 35.6 27 21.6Z", ink: "linen" },
    { d: "M42 28.8H46.6V30.2H42Z", ink: "deep" },
    ...put(
      [
        { d: "M26.6 14C27.6 6 33 1.8 38.4 1.4C43.4 3.2 46.4 8.4 46.8 14Z", ink: "red" },
        { d: box(24.6, 11.8, 24, 5.2, 2.6), ink: "linen" },
        { d: disc(38.4, 1, 2.6), ink: "linen" },
      ],
      0,
      hat,
    ),
  ];
  const sleeve: Piece[] = [
    { d: "M34 34.6L51 36.6L50 43L32.4 42.4Z", ink: "deep" },
    { d: box(48.6, 35.6, 4, 8.2, 1.8), ink: "linen" },
    { d: box(51.6, 36.4, 6.4, 6.8, 3), ink: "moss" },
  ];
  return [...all, ...(arm === "up" ? put(sleeve, 0, 0, -38, [34, 38]) : sleeve)];
}

const staff: Piece[] = [{ d: box(53.6, 7, 2.2, 57, 1), ink: "steel" }, ...flake(54.7, 4, 6.4, "steel")];
const sack: Piece[] = [
  { d: "M-7 63.6C-11 52 -7 42.6 2.6 41L1 36.4C4 34.8 8 34.8 11 36.4L9.4 41C17.6 43 20 54 16.4 63.6Z", ink: "moss" },
  { d: box(1.6, 39.6, 8.8, 2.8, 1.2), ink: "red" },
];
/** Who has asked for what. It goes on on the ground, and he ticks them off one by one. */
const list: Piece[] = [
  { d: "M52 33H68V56C68 59 69.6 60.4 72.6 60.4H86A1.6 1.6 0 0 1 86 63.8H64C56 63.8 52 60 52 53Z", ink: "paper" },
  { d: [37, 41, 45, 49].map((y) => `M58 ${y}H65.4V${y + 1.4}H58Z`).join(""), ink: "iron", isPale: true },
  { d: [37, 41, 45].map((y) => `M54 ${y}l1.1 1.6 1.7-2.4 .8 .6-2.4 3.4-2-2.4Z`).join(""), ink: "red" },
];
const pencil: Piece[] = moving("hammer", put([{ d: box(-1, -10, 2, 10), ink: "red" }, { d: "M-1 0H1L0 3Z", ink: "bark" }], 58, 47, 34));

export const hero: Hero = {
  rests: () => [...sack, ...staff, ...frost()],
  walks: () => [...sack, ...staff, ...frost()],
  sits: () => [...sack, ...staff, ...frost({ lid: 0.1 })],
  works: () => [...sack, ...list, ...frost({ lid: 0.1 }), ...pencil],
  // Mostly they write to him.
  needed: () => [...sack, ...frost({ lid: 0.95 }), ...brings(60, 38)],
  done: () => [...sack, ...frost({ arm: "up", lid: SHUT }), ...moving("letter", [...present(66), ...flake(72, 30, 5), ...flake(59, 6, 4), ...flake(80, 16, 3.4)])],
  // The sack is empty, but for a moth.
  spent: () => [
    { d: "M-9 63.6C-7 58.4 8 57 15.4 60L16.4 63.6Z", ink: "moss" },
    { d: "M2 44L-6 38.6L-5.4 47.4ZM2.8 44L10.4 37.2L11.2 45.8ZM1.6 41.8h1.6v5.2h-1.6Z", ink: "bone" },
    ...staff,
    ...frost({ lid: 0.05 }),
  ],
  sleeps: () => [...sack, ...press(frost({ lid: SHUT, isHatDown: true }), 0.9), ...moon(68, 8)],
};
