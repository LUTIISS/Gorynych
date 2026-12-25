import { disc, eye, type Hero, moving, type Piece, put, SHUT } from "../kit";
import { brings, moon } from "../props";

interface Pose {
  lid?: number;
  tail?: "down" | "fan" | "none";
  isOpen?: boolean;
}

/** One feather, from its quill at 0 to its eye. */
const feather = (long: number, turn: number, x = 22, y = 42): Piece[] =>
  put(
    [
      { d: `M0 -1.4C${-long * 0.3} ${-long * 0.12} ${-long * 0.7} ${-long * 0.2} ${-long} ${-long * 0.06}C${-long * 1.08} ${long * 0.02} ${-long * 1.02} ${long * 0.12} ${-long * 0.9} ${long * 0.12}C${-long * 0.6} ${long * 0.12} ${-long * 0.3} ${long * 0.08} 0 1.4Z`, ink: "fire" },
      { d: disc(Math.round(-long * 88) / 100, Math.round(long * 3) / 100, 3.4), ink: "heat" },
      { d: disc(Math.round(-long * 88) / 100, Math.round(long * 3) / 100, 1.5), ink: "deep" },
    ],
    x,
    y,
    turn,
  );
const tails: Record<NonNullable<Pose["tail"]>, Piece[]> = {
  down: [...feather(30, -22), ...feather(34, -4), ...feather(28, 14)],
  fan: [...feather(30, -26), ...feather(35, -2), ...feather(38, 22), ...feather(38, 46), ...feather(35, 70), ...feather(29, 92)],
  none: [{ d: "M23 38C18 36.6 15 34 13.4 30.6C17.4 31 22 33 25 36Z", ink: "skin" }],
};
const crest: Piece[] = [
  { d: "M40 9C38 4 38.4 0 40.6 -4C42 -0.4 42.4 4 42 8.6ZM43 8.4C43.4 3 46 -0.4 49.6 -2.6C49.4 1.6 47.4 5.6 45 9Z", ink: "heat" },
];

/** The firebird: her feathers are what the light of the page comes from, as long as she has some. */
function bird({ lid = 0.3, tail = "down", isOpen = false }: Pose = {}): Piece[] {
  const isPlucked = tail === "none";
  const legs: Piece[] = [
    { d: "M29 52h2.6v9.4h4.4a1.6 1.6 0 0 1 1.6 1.6v.8H29Z", ink: "straw", part: "left" },
    { d: "M35.4 52h2.6v9.4h4.4a1.6 1.6 0 0 1 1.6 1.6v.8H35.4Z", ink: "straw", part: "right" },
  ];
  const body = `M22 40C21 31 28 28 34 27C38 25 38.4 20 38.4 16C38.4 11 42 8 46 8C50.4 8 53 11.4 52.6 15.6C52 21 50 25 50 31C50 45 44 55 34.6 55C27 55 22.6 48.4 22 40Z${eye(47, 14.4, lid, 1.7)}`;
  const beak = isOpen ? "M52.4 12L61 10.4L53 15.4ZM52.4 16.4L60 19.4L52 18.4Z" : "M52.4 12.4L61.6 15.4L52.4 18Z";
  if (isPlucked) {
    return [
      ...tails.none,
      ...legs,
      { d: body, ink: "skin" },
      // where the feathers were
      { d: `${disc(30, 38, 0.8)}${disc(35, 35, 0.8)}${disc(40, 39, 0.8)}${disc(33, 44, 0.8)}${disc(38, 47, 0.8)}${disc(43, 32, 0.8)}${disc(44, 44, 0.8)}${disc(45, 25, 0.8)}${disc(28.4, 48, 0.8)}`, ink: "deep", isPale: true },
      { d: "M28 36C34 33 41 35 44 40C39 44.4 31.6 44 28 36Z", ink: "skin" },
      { d: "M29 37.4C34 40.6 39 41.4 43 40.4L42.4 41.8C38 43 33 41.8 28.6 38.6Z", ink: "deep", isPale: true },
      { d: beak, ink: "straw" },
      // the last one
      { d: "M42.4 8.6C42 5 43 2 45.4 0C46 3.4 45.6 6 44.4 8.4Z", ink: "heat" },
    ];
  }
  return [
    ...moving("tail", tails[tail]),
    ...legs,
    { d: body, ink: "fire" },
    { d: "M26 36C33 30.6 43 33 46.4 40C41 47.6 30.6 47.4 26 36Z", ink: "heat" },
    { d: "M28.4 37.6C34 41 40 41.6 45.2 40.4L44.4 42.4C39 43.8 33 42.8 28 39.4Z", ink: "deep" },
    { d: beak, ink: "straw" },
    ...crest,
  ];
}

const apple = (x: number, y: number, size = 4): Piece[] => [
  { d: `M${x} ${y - size * 0.7}C${x - size * 1.5} ${y - size * 1.4} ${x - size * 1.5} ${y + size} ${x} ${y + size}C${x + size * 1.5} ${y + size} ${x + size * 1.5} ${y - size * 1.4} ${x} ${y - size * 0.7}Z`, ink: "light" },
  { d: `M${x - 0.5} ${y - size * 0.7}L${x + 0.8} ${y - size * 1.7}L${x + 1.8} ${y - size * 1.5}L${x + 0.7} ${y - size * 0.6}Z`, ink: "bark" },
];
/** The apple tree of the tsar, from which somebody has eaten every night. */
const tree: Piece[] = [
  { d: "M80 63.8C81.4 54 80.4 44 84 33L80 24L82 23L85.6 30L90 22L92 23.4L87.4 34C86 44 86.4 54 87.8 63.8Z", ink: "bark" },
  { d: "M70 18C70 8 80 3 88 6C96 5 100 14 96 21C98 28 88 31 83 28C76 31 68 26 70 18Z", ink: "moss" },
  ...apple(77, 24, 3.4),
  ...apple(92, 21, 3.4),
  ...apple(85, 14, 3.4),
];
const plucked: Piece[] = [...feather(20, 176, -10, 61), ...feather(17, 8, 78, 61)];

export const hero: Hero = {
  rests: () => bird(),
  walks: () => bird(),
  sits: () => put(bird({ lid: 0.1 }).filter(({ part }) => part !== "left" && part !== "right"), 0, 8.8),
  works: () => [...tree, ...bird({ lid: 0.1 }), ...moving("hammer", apple(63, 17, 3.4))],
  needed: () => [...bird({ lid: 0.95, isOpen: true }), ...brings(66, 18)],
  done: () => [...bird({ lid: SHUT, tail: "fan" }), ...moving("letter", [{ d: "M66 26l1.4 3.6 3.6 1.4-3.6 1.4L66 36l-1.4-3.6-3.6-1.4 3.6-1.4ZM71 44l1 2.6 2.6 1-2.6 1L71 51.2l-1-2.6-2.6-1 2.6-1Z", ink: "heat" }])],
  // The fire has gone out, and all of it with her feathers.
  spent: () => [...plucked, ...bird({ lid: 0.05, tail: "none" })],
  // Her head under her wing, on a branch, and only the feathers glow.
  sleeps: () => [
    ...put(
      [
        { d: "M-14 55.4C10 52.4 40 53 66 50.4L66.6 54C40 57 10 57 -13.6 59Z", ink: "bark" },
        ...feather(30, -34, 22, 46),
        ...feather(32, -48, 22, 46),
        { d: "M20 42C20 32 30 28 38 29C47 30 52 37 50 45C48.6 52 42 55.4 34.6 55.4C26 55.4 20 50 20 42Z", ink: "fire" },
        { d: "M26 40C33 33.6 45 35 49 43.4C43 51 31 51 26 40Z", ink: "heat" },
        { d: "M28.4 41.4C35 45 42 45.4 48 43.8L47.2 45.8C41 47.6 34 46.8 28 43.2Z", ink: "deep" },
        { d: "M49.6 41.4L56 44.4L49.4 46.6Z", ink: "straw" },
      ],
      0,
      -10,
    ),
    ...moon(68, 8),
  ],
};
