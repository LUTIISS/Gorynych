import { disc, eye, type Hero, moving, type Piece, put, SHUT } from "../kit";
import { brings, moon } from "../props";

interface Pose {
  lid?: number;
  /** He howls with his head back. */
  howls?: boolean;
  isOpen?: boolean;
  tail?: "up" | "down" | "fishing";
}

const tails: Record<NonNullable<Pose["tail"]>, string> = {
  up: "M17 55C6 57 -4 49 -6 38C-7 34 -3 32 -1 35C2 41 8 44 17 44Z",
  down: "M18 50C9 50 3 55 -4 61.6C-7 63.8 -4 64.4 0 63.8C8 62.6 14 61 19 58Z",
  // Down into the hole behind him
  fishing: "M18 47C8 46 0 50 -4 58C-5 61 -6 63.8 -5 63.8H4C5 60 9 57.6 18 57Z",
};

const head = ({ lid = 0.3, isOpen = false }: Pose): Piece[] => [
  { d: "M26 34V17L24.6 3.6L33.4 11.4L40.6 3.4L42.6 14.6L48 18.6L61 23.4C62 26 60.6 28.4 57 28.8L44 30.6C42 35 38 37 32 37Z" + eye(42.4, 19.4, lid, 1.8), ink: "fur" },
  // the pale cheek, the nose, and the teeth he is known for
  { d: "M44 26.4L60.4 27C59.4 28.4 58.4 28.7 57 28.8L44 30.6C42 34 39 36 35 36.6C38 33 41 29.6 44 26.4Z", ink: "bone" },
  { d: disc(60, 23.8, 1.9), ink: "dusk" },
  isOpen ? { d: "M45 29.8L57.4 28.8L54.6 34.6L44.6 33.4Z", ink: "deep" } : { d: "M49 28.4l1.5 3.2 1.5-3.5 1.5 3.1 1.3-3.2Z", ink: "linen" },
];

/** The grey wolf. He runs errands for princes, and once he went fishing with his tail. */
function wolf({ tail = "up", howls = false, ...pose }: Pose = {}): Piece[] {
  return [
    { d: tails[tail], ink: "fur", part: "tail" },
    { d: "M17 48C13 52 14 58 17 61.4H26.4A2.6 2.6 0 0 1 29 64H13.6C9.6 58 10 50 15 45Z", ink: "dusk", part: "left" },
    { d: "M13.6 63.8C10.6 50 17 37 27 32H43C45.6 42 44 52 41 63.8H34.6L33 54C28 55 25.6 58 25 63.8Z", ink: "fur" },
    { d: "M33 43H40.6V60.4H43A2.8 2.8 0 0 1 45.8 63.2V64H33Z", ink: "fur", part: "right" },
    { d: "M38 36C42.4 41 43.4 47 42 53.6C38.6 50 36.6 44 35.6 37Z", ink: "bone" },
    ...(howls ? put(head(pose), 0, 2, -48, [33, 30]) : head(pose)),
  ];
}

/** The hole in the ice, and the edge of it that the tail goes behind. */
const ice: Piece[] = [
  { d: "M-15 56.4H14L18 60V62H-15Z", ink: "steel" },
  { d: "M-12.6 59.4C-12.6 56.8 9.4 56.8 9.4 59.4V63H-12.6Z", ink: "water" },
];
const edge: Piece = { d: "M-15 60C-9 63 5 63 12 60.4L18 60V64H-15Z", ink: "steel" };
const fish = (x: number, y: number, long: number, turn = 0): Piece[] =>
  put([{ d: `M0 0C${long * 0.3} ${-long * 0.3} ${long * 0.7} ${-long * 0.3} ${long} 0C${long * 0.7} ${long * 0.3} ${long * 0.3} ${long * 0.3} 0 0Z${disc(long * 0.78, -long * 0.04, 0.8)}M0 0L${-long * 0.32} ${-long * 0.22}V${long * 0.22}Z`, ink: "red" }], x, y, turn);

export const hero: Hero = {
  rests: () => wolf(),
  walks: () => wolf(),
  sits: () => wolf({ lid: 0.1, tail: "down" }),
  // "Come, fish, the big ones and the small ones."
  works: () => [...ice, ...wolf({ lid: 0.1, tail: "fishing" }), edge, ...fish(56, 61.6, 11), ...fish(73, 62, 8)],
  needed: () => [...wolf({ lid: 0.95 }), ...brings(64, 32, 6)],
  done: () => [...wolf({ howls: true, isOpen: true, lid: SHUT }), ...moving("letter", fish(60, 58, 20, -8))],
  // It has frozen to the ice, and there he sits.
  spent: () => [...wolf({ lid: 0.05, tail: "fishing" }), { d: "M-15 64V58.6L-11 55.4L-6 57.4L0 53.6L6 57L11 55L15.6 59.4V64Z", ink: "steel" }],
  sleeps: () => [
    { d: "M2 63.8C-4 50 10 41 30 41C46 41 58 48 60 56C61 60 60 63 59 63.8Z", ink: "dusk" },
    { d: `M28 63.8C26 57 30 51.6 34 49.6L33 42L40 46L46 41.6L47.6 49C54 51 59.4 54.6 64.6 59.6C65.6 61.6 64 63.8 61 63.8Z${eye(47.6, 55.4, SHUT, 1.8)}`, ink: "fur" },
    { d: disc(63.4, 60.6, 1.9), ink: "dusk" },
    { d: "M2 63.8C0 58 8 54.6 18 55.6C27 56.6 32 60 33 63.8Z", ink: "fur" },
    ...moon(72, 12),
  ],
};
