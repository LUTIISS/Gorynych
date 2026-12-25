import { box, disc, type Hero, type Piece, put } from "../kit";
import { brings, moon } from "../props";

interface Pose {
  /** How far it has let itself down on its legs, from 0 to 1. */
  sits?: number;
  isDark?: boolean;
  lean?: number;
}

/** The hut of Baba Yaga: it stands on chicken legs and turns its door to whoever asks. */
function hut({ sits = 0, isDark = false, lean = 0 }: Pose = {}): Piece[] {
  const down = sits * 9;
  const leg = (x: number, part: "left" | "right"): Piece => {
    const knee = 54 + down * 0.5;
    return { d: `M${x} ${46 + down}h3.4L${x + 5.6} ${knee}L${x + 3} 61.2l6.4 1V63.6H${x - 4.6}v-1.4l4-1L${x + 1.4} ${knee}Z`, ink: "straw", part };
  };
  const pane = box(33, 29 + down, 11, 10);
  const all: Piece[] = [
    leg(22.4, "left"),
    leg(38, "right"),
    // walls of logs, and the window that is its eye
    { d: `${box(15, 24 + down, 34, 23, 1)}${pane}`, ink: "wood" },
    { d: [29.4, 41.4].map((y) => box(13, y + down, 38, 1.7)).join("") + box(13, 35.4 + down, 20, 1.7) + box(44, 35.4 + down, 7, 1.7), ink: "bark", isPale: true },
    { d: pane, ink: isDark ? "bark" : "light" },
    { d: box(37.7, 29 + down, 1.6, 10), ink: "bark" },
    { d: box(33, 33.2 + down, 11, 1.6), ink: "bark" },
    { d: box(40, 3 + down, 6, 12), ink: "iron" },
    // the roof
    { d: `M7 ${26 + down}L31 ${3 + down}L36 ${3 + down}L57 ${26 + down}H50L33.4 ${10 + down}L14 ${26 + down}Z`, ink: "bark" },
    { d: `M14 ${26 + down}L33.4 ${8.6 + down}L50 ${26 + down}Z`, ink: "wood" },
  ];
  return lean === 0 ? all : put(all, 0, 0, lean, [32, 62]);
}

const smoke: Piece[] = [
  { d: disc(44, 2.4, 3.4), ink: "smoke", part: "smoke" },
  { d: disc(48.4, -5.1, 2.3), ink: "smoke", part: "smoke" },
];

export const hero: Hero = {
  rests: () => hut(),
  walks: () => hut(),
  sits: () => hut({ sits: 0.6 }),
  works: () => [...smoke, ...hut()],
  needed: () => [...hut(), ...brings(54, 40, -8)],
  // It blows a ring.
  done: () => [...hut({ lean: -4 }), { d: `${disc(44, -5, 5.7)}${disc(44, -5, 3.3)}`, ink: "smoke" }],
  spent: () => hut({ isDark: true, lean: 6 }),
  sleeps: () => [...hut({ sits: 1, isDark: true }), ...moon(66, 6)],
};
