import { disc, eye, type Hero, type Piece, put, SHUT } from "../kit";
import { brings } from "../props";

interface Pose {
  lid?: number;
  /** How high the tail is, from -1 to 1 and a bit. */
  tail?: number;
}

const chain: Piece[] = [0, 1, 2, 3, 4].map((link): Piece => {
  const [x, y] = [26.4 + link * 4.4, 38.9 + Math.round(Math.sin((link / 4) * Math.PI) * 36) / 10];
  return { d: `${disc(x, y, 2.5)}${disc(x, y, 0.9)}`, ink: "light" };
});

/** The learned cat of the oak: to the right he sings, to the left he tells tales. He reads what he writes. */
function cat({ lid = 0.3, tail = 0 }: Pose = {}): Piece[] {
  const up = tail * 6;
  return [
    { d: `M15 56C4 57 -1 48 ${2 - tail * 2} ${36 - up}C${3 - tail} ${31 - up} ${9 - tail} ${32 - up} ${8 - tail} ${37 - tail * 5}C6.6 44 9 49.4 16 48.6Z`, ink: "fur", part: "tail" },
    { d: "M17 50h6v11.4h2.2a2.4 2.4 0 0 1 2.4 2.4v.2H17Z", ink: "dusk", part: "left" },
    { d: "M31 50h6v11.4h2.2a2.4 2.4 0 0 1 2.4 2.4v.2H31Z", ink: "fur", part: "right" },
    { d: "M14 60C11 46 18 36 28 34H44C46 44 43 52 40 60Z", ink: "fur" },
    { d: "M37 42C41 45 42 52 40 60H34C36 54 36 48 34.6 43Z", ink: "bone" },
    { d: `M25 34.6V19.4L23.6 6.6L33.4 13.4H42.4L51.4 6.4L50.6 19.6L56 25.6C56 31 50 34.6 44 35.4Z${eye(45, 21.6, lid, 2)}`, ink: "fur" },
    // the snout, the nose and the whiskers
    { d: "M46 27.4H57.4C56.6 31.4 51.6 33.8 46.6 34.2Z", ink: "bone" },
    { d: "M53.6 24.2H57.4L56 27.4Z", ink: "red" },
    { d: "M46.4 28.8H60.6V29.8H46.4ZM46.6 31.4L59.6 33.4V34.4L46.4 32.4Z", ink: "dusk" },
    ...chain,
  ];
}

const book: Piece[] = put(
  [
    { d: "M0 0L13 3.4V17L0 13.6Z", ink: "paper" },
    { d: "M0 0L-13 3.4V17L0 13.6Z", ink: "bone" },
    { d: "M-14 4.4V19L0 15.4L14 19V4.4L13 3.4V17L0 13.6L-13 17V3.4Z", ink: "red" },
    { d: "M2.4 4.4L10.6 6.6V7.8L2.4 5.6ZM2.4 7.4L10.6 9.6V10.8L2.4 8.6ZM-2.4 4.4L-10.6 6.6V7.8L-2.4 5.6Z", ink: "iron", isPale: true },
  ],
  66,
  44,
);
const note: Piece = { d: "M0 0V-13L9 -15V-3.4a3.4 2.8 0 1 1 -2 -2.5V-11L2 -9.9V.6a3.4 2.8 0 1 1 -2 -2.5Z", ink: "light", part: "letter", turn: "translate(66 16)" };

const curled: Piece[] = [
  { d: "M4 63.8C-2 52 10 40 30 41C36 41.2 40 42.6 43 44.8V63.8Z", ink: "fur" },
  { d: `M34 63.8C31 56 34 47.6 36 45L35.4 37.4L42 41.6H49L55 37V46.6C59.6 51 60 58 57 63.8Z${eye(50, 52, SHUT, 2)}`, ink: "fur" },
  { d: "M52 56.4H62C61.4 60.4 58 63 53 63.8H50Z", ink: "bone" },
  { d: "M59.4 54H62.8L61.6 56.8Z", ink: "red" },
  { d: "M6 63.8C14 58 26 57.4 38 60.4L36 63.8Z", ink: "dusk" },
];

export const hero: Hero = {
  rests: () => cat(),
  walks: () => cat({ tail: 1 }),
  sits: () => cat({ lid: 0.1 }),
  works: () => [...cat({ lid: 0.05 }), ...book],
  needed: () => [...cat({ lid: 0.95, tail: 0.6 }), ...brings(64, 31, 6)],
  done: () => [...cat({ lid: SHUT, tail: 1.6 }), note],
  spent: () => cat({ lid: 0, tail: -1.4 }),
  sleeps: () => curled,
};
