import { type Scores, SPENT } from "./jokes.ts";
import { SERIOUS, SHUT, WIDE } from "./necks.ts";

/** The jokes of the later scenes, written as jokes.ts explains. The build puts them beside those scenes, and not into the script. */
export const scores: Scores = {
  /**
   * Two of them on the first screen, whoever they are: the first one begins, and the second one answers. It may begin by itself, so it is
   * over after five seconds, and nobody has to stop it.
   */
  duel: {
    from: 0,
    to: 0.5,
    lasts: 5000,
    point: 0,
    heads: [
      {
        // It turns around, aims, and is very pleased with itself. Until the other one comes up again.
        faces: [0, 1, 3950, 0],
        fire: [780, 27, 480],
        lid: [0, 0, 1330, -0.2, 2170, WIDE, 2540, SHUT, 3280, WIDE, 3430, SHUT, 3540, WIDE, 4050, SERIOUS],
        ducks: [2540, 0, 2690, 1, 3060, 1, 3280, 0],
        soot: [2640, 4800],
        shakes: [4620, 4950],
      },
      {
        // It hears the breath, looks around, and has all of it in its face.
        faces: [470, 1, 3950, 0],
        lid: [470, WIDE, 830, SHUT, 1900, WIDE, 2020, SHUT, 2120, 0, 2990, -0.2, 3280, WIDE, 4050, SERIOUS],
        ducks: [860, 0, 1010, 1, 1640, 1, 1880, 0],
        fire: [2460, 27, 480],
        soot: [950, 4740],
        shakes: [4560, 4900],
      },
      undefined,
    ],
    smoke: [
      [1130, 1, "wisp"],
      [1340, 1, "cloud"],
      [1400, 0, "nose"],
      [1580, 1, "wisp"],
      [2830, 0, "wisp"],
      [2960, 0, "cloud"],
      [3080, 1, "nose"],
      [3600, 1, "nose"],
      [3700, 0, "nose"],
      [4680, 1, "wisp"],
      [4760, 0, "wisp"],
    ],
  },

  /** The work comes back, and the review is a roast. */
  roast: {
    from: 2.36,
    to: 2.86,
    stays: [2.53, 2.61],
    lasts: 4100,
    point: 1500,
    heads: [
      {
        // It has its head in the work and notices nothing. It comes up out of the middle of the fire, and has to cough.
        bow: [900, 1, 1120, 0, 3650, 0, 3900, 1],
        soot: 900,
        lid: [0, SERIOUS, 1000, WIDE, 1900, SHUT, 2030, WIDE, 2210, SHUT, 2330, WIDE, 2760, SHUT, 2900, WIDE, 3300, SERIOUS],
        cheeks: [2560, 0, 2760, 0.8, 2830, 0],
        mouth: [2780, 0, 2840, 0.9, 3020, 0.8, 3160, 0],
        back: [2560, 0, 2760, 2, 2840, -2.5, 3160, 0],
      },
      {
        // It sneaks up on it first, and has a good look at what it has done.
        keeps: [300, 33, 650, 39, 790, 30, 1450, 33, 2150, 35],
        fire: [740, 46, 740],
        tilt: [560, 0, 740, -0.4, 1430, -0.4, 1700, 0],
        lid: [0, 0, 2200, SERIOUS],
      },
      undefined,
    ],
    smoke: [
      [1500, 0, "wisp"],
      [1750, 0, "wisp"],
      [1800, 1, "wisp"],
      [2840, 0, "cloud"],
    ],
  },

  /** The work is accepted: only a ring. */
  ring: {
    from: 2.9,
    to: 3.2,
    stays: [2.8, 3.26],
    lasts: 2300,
    point: 900,
    heads: [
      undefined,
      {
        bow: [0, 1, 320, 0, 1850, 0, 2150, 1],
        cheeks: [260, 0, 600, 0.7, 700, 0],
        mouth: [600, 0, 700, 0.35, 1000, 0.35, 1200, 0],
        tilt: [300, 0, 600, -0.16, 1500, -0.16, 1850, 0],
        lid: [0, SERIOUS, 640, 0, 1500, SERIOUS],
      },
      undefined,
    ],
    smoke: [[720, 1, "ring"]],
  },

  /** It has held it in until the yes. */
  push: {
    from: 6.8,
    to: 7.1,
    stays: [6.8, 7.1],
    lasts: 2100,
    point: 700,
    heads: [
      {
        cheeks: [0, 1, 270, 1, 330, 0],
        back: [0, 0, 240, 2, 340, -1.5, 1180, 0],
        shakes: [0, 300],
        fire: [300, 42, 880],
        lid: [0, SHUT, 300, 0, 1180, WIDE, 1800, SERIOUS],
      },
      { eye: [0, -1, 0], lid: [0, SERIOUS, 340, WIDE, 1700, SERIOUS] },
      undefined,
    ],
    smoke: [
      [1300, 0, "cloud"],
      [1600, 0, "wisp"],
    ],
  },

  /** One has run dry, and another one goes on. */
  dry: {
    from: 12.03,
    to: 12.98,
    lasts: 6000,
    point: 4100,
    heads: [
      {
        // The deepest breath of all, and nothing comes. The mouth stays open, and it has a look at it.
        gulp: [800, 1420],
        back: [800, 0, 1440, 7, 1800, 7, 1880, -4, 2300, 0],
        cheeks: [920, 0, 1440, 1, 1800, 1, 1860, 0],
        shakes: [1360, 1800],
        mouth: [1800, 0, 1860, 1, 2700, 1, 3150, 0.15, 3300, 0],
        eye: [2150, 1.2, 0.9, 3100, 0, 0],
        lid: [0, SERIOUS, 1360, WIDE, 2550, SHUT, 2670, 0, 3100, SPENT.lid],
        tilt: [2700, 0, 3300, SPENT.tilt],
      },
      {
        // It looks at that, looks away, and burns.
        eye: [1400, 1.1, -0.5, 2900, -1.1, 0.1, 3360, 0, 0],
        fire: [3800, 104, 860],
        lid: [0, SERIOUS, 1880, 0.75, 2900, -0.15, 3360, SERIOUS, 4750, -0.05],
      },
      // The third one sleeps through all of it, nearly.
      { lid: [0, SERIOUS, 1100, SHUT, 3950, 0.1, 4700, SHUT, 5700, SERIOUS] },
    ],
    smoke: [
      // It smells of something before it has begun.
      [80, 0, "nose"],
      [480, 0, "nose"],
      [1890, 0, "wisp"],
      [4850, 1, "cloud"],
    ],
  },
};
