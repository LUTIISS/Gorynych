import { disc, type Hero, moving, type Piece, put } from "../kit";
import { brings, moon } from "../props";

/** Drawn as she lies on the gingerbread of the chronicle, looking to the left and twelve times as large. */
const own = (d: string, ink: Piece["ink"], part?: Piece["part"]): Piece => ({ d, ink, turn: "scale(-.08 .08)", ...(part && { part }) });
const scale = (x: number, y: number) => `M${x} ${y - 40}C${x + 42} ${y - 40} ${x + 42} ${y + 40} ${x} ${y + 40}C${x + 16.8} ${y + 14} ${x + 16.8} ${y - 14} ${x} ${y - 40}Z`;
const scales = [[-92, -134], [-14, -178], [-14, -90], [66, -134], [66, -46], [66, 42], [142, -92], [142, -4]].map(([x, y]) => scale(x!, y!)).join("");

interface Pose {
  look?: "tired" | "awake" | "asleep";
  hasCrown?: boolean;
}

const looks: Record<NonNullable<Pose["look"]>, Piece[]> = {
  tired: [own(disc(-250, -70, 37), "linen"), own("M-276 -66A26 26 0 0 0 -224 -66Z", "dusk"), own("M-292 -80H-208V-64H-292Z", "deep")],
  awake: [own(disc(-250, -70, 40), "linen"), own(disc(-256, -68, 21), "dusk")],
  asleep: [own("M-290 -72H-210V-56H-290Z", "deep")],
};

/** The golden fish. She has granted three wishes, and what the person wants now is the first version again. */
function fish({ look = "tired", hasCrown = true }: Pose = {}): Piece[] {
  return [
    own("M278 -92C330 -172 416 -214 474 -206C452 -150 418 -104 366 -70C416 -44 452 2 470 62C408 62 324 14 278 -56Z", "fire", "tail"),
    own("M-92 -222C-60 -296 30 -324 120 -300C108 -262 110 -230 128 -190C60 -230 -20 -236 -92 -222Z", "fire"),
    own("M-40 128C-30 172 6 196 58 196C54 162 62 136 82 112C44 126 4 132 -40 128Z", "fire"),
    own("M-330 -40C-300 -170 -160 -238 0 -232C130 -227 236 -160 292 -74C236 40 130 122 -10 130C-170 138 -300 70 -330 -40Z", "heat"),
    own("M-330 -40C-322 -98 -286 -152 -232 -186C-196 -136 -176 -84 -178 -28C-180 28 -200 72 -236 100C-290 70 -324 20 -330 -40Z", "skin"),
    { ...own(scales, "linen"), isPale: true },
    own("M-120 6C-60 -14 2 6 26 62C-34 74 -96 58 -120 6Z", "fire"),
    ...(hasCrown ? [own("M-262 -176L-300 -286L-240 -242L-214 -318L-172 -248L-112 -296L-130 -198C-176 -214 -226 -206 -262 -176Z", "linen")] : []),
    ...looks[look],
    own("M-318 10C-298 -2 -272 4 -252 24L-262 34C-278 18 -298 16 -312 24Z", "deep"),
  ];
}

/** The sea is as wide as she is. */
const wave = (y: number, isPale = false): Piece => ({ d: `M-4 ${y}C0 ${y - 3.4} 4 ${y - 3.4} 8 ${y}C12 ${y + 3.4} 16 ${y + 3.4} 20 ${y}C24 ${y - 3.4} 28 ${y - 3.4} 32 ${y}C36 ${y + 3.4} 40 ${y + 3.4} 44 ${y}C48 ${y - 3.4} 52 ${y - 3.4} 56 ${y}C60 ${y + 3.4} 64 ${y + 3.4} 68 ${y}V63.8H-4Z`, ink: "water", ...(isPale && { isPale }) });
const trough: Piece[] = put([{ d: "M0 0H46L40.5 11.6H5.5Z", ink: "wood" }, { d: "M-1.8 -1.6H47.8V1.6H-1.8Z", ink: "straw" }], 9, 52.2);
/** What is left when all wishes have been used up. */
const broken: Piece[] = put(
  [
    { d: "M0 0H22.4L26 5.4 22.8 11.6H5.5Z", ink: "wood" },
    { d: "M-1.8 -1.6H23.4V1.6H-1.8Z", ink: "straw" },
    { d: "M29 0.8L47.4 4.4 40.6 11.6 26.8 9.6 30 4.8Z", ink: "wood" },
    { d: "M28.4 -0.8L48.8 3.2 48.2 6 27.8 2Z", ink: "straw" },
  ],
  9,
  52.2,
);
const bubbles: Piece[] = moving("smoke", [{ d: disc(66, 30, 2.6), ink: "linen" }, { d: disc(71, 20, 1.8), ink: "linen" }, { d: disc(67.6, 11, 1.2), ink: "linen" }]);

export const hero: Hero = {
  rests: () => [...put(fish(), 32, 43), wave(59)],
  walks: () => [...moving("hop", put(fish(), 32, 43)), wave(59)],
  // She sits in the trough of the old woman and reads along
  sits: () => [...put(fish(), 32, 42.6), ...trough],
  works: () => [...bubbles, ...put(fish(), 32, 43), wave(59)],
  needed: () => [...put(fish({ look: "awake" }), 32, 43), wave(59), ...brings(69, 44)],
  done: () => [...put(fish({ look: "asleep" }), 33, 32, -20), wave(59), { d: `${disc(12, 50, 1.8)}${disc(6, 44, 1.2)}${disc(53, 52, 1.6)}${disc(59, 46, 1.1)}${disc(20, 53, 1)}`, ink: "water", part: "letter" }],
  spent: () => [wave(60.6, true), ...broken, ...put([{ d: "M-7.6 0L-9.4 -8.8L-4 -5.2L0 -10.6L4 -5.2L9.4 -8.8L7.6 0Z", ink: "linen" }], 71, 63.6, 8)],
  sleeps: () => [...put(fish({ look: "asleep" }), 32, 47.4), wave(49.4), ...moon(70, 8)],
};
