// Makes the sounds of the notices by nothing but arithmetic, so that they belong to nobody else: node packaging/sounds/make.ts
// They lie in web/src/news/sounds. The page plays them from there, and bundle.sh puts them into the app for macOS. Another sound
// gets another name (`Sound::file` in apps/server/src/news.rs, `files` in web/src/news/sounds.ts): macOS may remember the old one.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RATE = 48_000;

/** One way in which a thing swings: how high in Hz, how strong, and after how many seconds it is 60 dB weaker. */
type Mode = [height: number, strength: number, seconds: number];

interface Touch {
  at?: number;
  strength?: number;
  /** A finger is slower than a hammer. In seconds. */
  attack: number;
  /** How far the height is moved at a moment, 1 is not at all. */
  bend?: (time: number) => number;
  /** A string that is let go begins at its widest, a thing that is hit begins at rest. */
  letGo?: boolean;
}

const silence = (seconds: number) => new Float64Array(Math.round(seconds * RATE));

const opened = (time: number, attack: number) => (time < attack ? 0.5 - 0.5 * Math.cos((Math.PI * time) / attack) : 1);

function ring(into: Float64Array, modes: Mode[], { at = 0, strength = 1, attack, bend, letGo = false }: Touch) {
  const from = Math.round(at * RATE);
  for (const [height, loud, seconds] of modes) {
    const step = (2 * Math.PI * height) / RATE;
    const fades = Math.exp(-Math.log(1000) / (seconds * RATE));
    let left = loud * strength;
    let angle = letGo ? Math.PI / 2 : 0;
    for (let place = from; place < into.length && left > 1e-7; place += 1) {
      const time = (place - from) / RATE;
      into[place]! += Math.sin(angle) * left * opened(time, attack);
      angle += bend ? step * bend(time) : step;
      left *= fades;
    }
  }
}

/** Always the same, so that the files are the same whoever makes them. */
function dice(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

type Filter = (value: number) => number;

/** Of the second order, as everybody writes it down. */
function filter(b0: number, b1: number, b2: number, a1: number, a2: number): Filter {
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x) => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}

/** Lets through what is low, what is high, or what lies in the middle (the cookbook of Robert Bristow-Johnson). */
function pass(kind: "low" | "high" | "band", height: number, width = 0.707): Filter {
  const turn = (2 * Math.PI * height) / RATE;
  const [cos, alpha] = [Math.cos(turn), Math.sin(turn) / (2 * width)];
  const all = 1 + alpha;
  const [a1, a2] = [(-2 * cos) / all, (1 - alpha) / all];
  if (kind === "low") return filter((1 - cos) / 2 / all, (1 - cos) / all, (1 - cos) / 2 / all, a1, a2);
  if (kind === "high") return filter((1 + cos) / 2 / all, -(1 + cos) / all, (1 + cos) / 2 / all, a1, a2);
  return filter(alpha / all, 0, -alpha / all, a1, a2);
}

interface Hiss {
  at?: number;
  strength: number;
  seconds: number;
  /** Around what height it lies, and how narrow. */
  middle: number;
  width: number;
}

/** What is heard of the touch itself. */
function scratch(into: Float64Array, random: () => number, { at = 0, strength, seconds, middle, width }: Hiss) {
  const ATTACK = 0.001;
  const from = Math.round(at * RATE);
  const band = pass("band", middle, width);
  for (let place = from; place < into.length; place += 1) {
    const time = (place - from) / RATE;
    if (time > seconds * 1.4 + ATTACK) break;
    const fades = Math.exp((-Math.log(1000) * Math.max(0, time - ATTACK)) / seconds);
    into[place]! += band(random() * 2 - 1) * strength * opened(time, ATTACK) * fades;
  }
}

interface Room {
  /** Seconds until the walls are 60 dB weaker, and until the first of them answers. */
  seconds: number;
  far: number;
  /** How much of what is heard comes from the walls. */
  wet: number;
  /** Nothing above it comes back from them. */
  dark: number;
}

/** The walls around: a hiss that dies away, which everything is smeared with. */
function inRoom(sound: Float64Array, random: () => number, { seconds, wet, dark, far }: Room) {
  const length = Math.round(seconds * RATE);
  const [low, high] = [pass("low", dark), pass("high", 180)];
  const walls = silence(seconds).map((_, place) => high(low(random() * 2 - 1)) * Math.exp((-Math.log(1000) * place) / length));
  const power = Math.sqrt(walls.reduce((sum, value) => sum + value * value, 0));
  const first = Math.round(far * RATE);
  const back = new Float64Array(sound.length);
  for (let from = 0; from < sound.length - first; from += 1) {
    const value = sound[from]! / power;
    if (Math.abs(value) < 1e-7) continue;
    const until = Math.min(length, sound.length - first - from);
    for (let place = 0; place < until; place += 1) back[from + first + place]! += value * walls[place]!;
  }
  return sound.map((value, place) => value * (1 - wet) + back[place]! * wet);
}

/**
 * The loudest moment, as a sound level meter sees it that answers within an eighth of a second, weighted as the broadcasters
 * do it (ITU-R BS.1770). So a short knock and a long ring are heard as equally loud.
 */
function loudness(sound: Float64Array) {
  const shelf = filter(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585);
  const floor = filter(1, -2, 1, -1.99004745483398, 0.99007225036621);
  const answers = 1 - Math.exp(-1 / (0.125 * RATE));
  let [now, best] = [0, 0];
  for (const value of sound) {
    now += (floor(shelf(value)) ** 2 - now) * answers;
    best = Math.max(best, now);
  }
  return -0.691 + 10 * Math.log10(best);
}

/** So loud is every one of them. The sounds of macOS itself lie between -27 and -15, half of them above -21. */
const LOUDNESS = -23.5;

/** Without an edge at the end, and as loud as the others. */
function finish(sound: Float64Array, fade: number) {
  const ended = sound.map((value, place) => value * opened((sound.length - 1 - place) / RATE, fade));
  const gain = 10 ** ((LOUDNESS - loudness(ended)) / 20);
  return ended.map((value) => value * gain);
}

/** One channel, 16 bits: what macOS and every browser can play. */
function wav(sound: Float64Array) {
  const [file, length] = [Buffer.alloc(44 + sound.length * 2), sound.length * 2];
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + length, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(length, 40);
  sound.forEach((value, place) => file.writeInt16LE(Math.round(value * 32767), 44 + place * 2));
  return file;
}

// ---------------------------------------------------------------------------------------- somebody waits for the person: gusli

/** The wooden wing under the strings: what it carries well, how narrow that is, and by how much. */
const WING: [height: number, width: number, gain: number][] = [
  [265, 5, 1.1],
  [440, 7, 0.8],
  [800, 7, 0.7],
  [1350, 6, 0.6],
  [2500, 4, 0.35],
];
const carried = (height: number) =>
  0.55 +
  WING.reduce((sum, [middle, width, gain]) => {
    const off = width * (height / middle - middle / height);
    return sum + gain / Math.sqrt(1 + off * off);
  }, 0);

/**
 * A metal string, let go by a finger. Two of them lie side by side, never quite in tune, and each swings in two directions. After so
 * many `seconds` its lowest tone is gone.
 */
function pluck(into: Float64Array, random: () => number, height: number, at: number, strength: number, seconds: number) {
  /** The finger is there, counted in lengths of the string. The softer it is, the less of what lies above so many Hz it wakes. */
  const [FINGER, SOFT] = [0.17, 3400];
  /** It is no thread: the higher tones lie a little too high. */
  const STIFF = 1.6e-4;
  // Pulled aside it is tighter than at rest.
  const bend = (time: number) => 1 + 0.0035 * Math.exp(-time / 0.035);
  for (const [cents, share] of [
    [-1.1, 0.58],
    [1.3, 0.42],
  ] as const) {
    const own = height * 2 ** (cents / 1200);
    const modes: Mode[] = [];
    for (let k = 1; ; k += 1) {
      const high = k * own * Math.sqrt((1 + STIFF * k * k) / (1 + STIFF)) * (1 + (random() - 0.5) * 0.0004);
      if (high > 9000) break;
      const loud = ((Math.sin(Math.PI * k * FINGER) / k) * carried(high) * Math.exp(-high / SOFT)) * share;
      const lasts = (seconds * (0.85 + 0.3 * random())) / (1 + (high / 1250) ** 1.3);
      modes.push([high, loud * 0.74, lasts], [high * 1.0004, loud * 0.26, lasts * 2]);
    }
    ring(into, modes, { at, strength, bend, attack: 0.0022, letGo: true });
  }
  // The knock on the wood, and the little scratch of the string.
  const wood: Mode[] = [[185, 0.05, 0.08], [292, 0.09, 0.09], [452, 0.06, 0.07], [770, 0.03, 0.05]];
  ring(into, wood, { at, strength, attack: 0.002 });
  scratch(into, random, { at, strength: 0.06 * strength, seconds: 0.02, middle: 2800, width: 0.8 });
}

/**
 * A finger over five strings, upwards. Neighbours would tremble against each other, so the other hand stops every second one, as one
 * does it on a gusli. The last one leaves it open: something is still to come, and the bell is what comes.
 */
function strum() {
  const random = dice(2);
  const sound = silence(0.9);
  const [RINGS, STOPPED] = [1.6, 0.5];
  for (const [height, at, strength, seconds] of [
    [440, 0, 0.5, RINGS],
    [493.88, 0.036, 0.52, STOPPED],
    [587.33, 0.07, 0.6, RINGS],
    [659.26, 0.102, 0.72, STOPPED],
    [783.99, 0.133, 1, RINGS],
  ] as const) {
    pluck(sound, random, height, at, strength, seconds);
  }
  return finish(inRoom(sound, random, { seconds: 0.5, wet: 0.13, dark: 3000, far: 0.012 }), 0.25);
}

// ---------------------------------------------------------------------------------------------------- everybody has finished: a bell

/** The one under the shaft bow of a coach, struck once. Its third is a major one: it brings good news. */
function bell() {
  const random = dice(5);
  const sound = silence(0.9);
  const LOWEST = 587.33;
  const tones: Mode[] = [
    [1, 0.55, 1.6],
    [2, 1, 1.1],
    [2.52, 0.42, 0.75],
    [3.01, 0.22, 0.5],
    [4.02, 0.4, 0.5],
    [5.06, 0.12, 0.3],
    [6.07, 0.13, 0.25],
    [8.3, 0.05, 0.15],
  ];
  // No bell is quite round, so each of its tones is two that lie side by side.
  const modes = tones.flatMap(([times, loud, seconds]): Mode[] => [
    [LOWEST * times, loud * 0.75, seconds],
    [LOWEST * times + 2.4, loud * 0.25, seconds],
  ]);
  ring(sound, modes, { attack: 0.0025 });
  scratch(sound, random, { strength: 0.08, seconds: 0.014, middle: 2600, width: 0.8 });
  return finish(inRoom(sound, random, { seconds: 0.6, wet: 0.13, dark: 3000, far: 0.015 }), 0.3);
}

// -------------------------------------------------------------------------------------------------- something went wrong: a clay pot

/** The knuckles on it, once. The air inside goes down while it sounds, as in any jug: something is not right in there. */
function pot() {
  const random = dice(7);
  const sound = silence(0.55);
  const AIR = 233;
  const sinks = (time: number) => 1 + 0.5 * Math.exp(-time / 0.05);
  ring(sound, [[AIR, 1, 0.42], [AIR * 2.02, 0.5, 0.2], [AIR * 3.05, 0.14, 0.1]], { attack: 0.004, bend: sinks });
  ring(sound, [[612, 0.42, 0.11], [985, 0.3, 0.08], [1540, 0.14, 0.05], [2310, 0.05, 0.035]], { attack: 0.0015 });
  scratch(sound, random, { strength: 0.12, seconds: 0.016, middle: 1300, width: 0.7 });
  return finish(inRoom(sound, random, { seconds: 0.3, wet: 0.1, dark: 1800, far: 0.007 }), 0.15);
}

const folder = join(import.meta.dirname, "../../web/src/news/sounds");
mkdirSync(folder, { recursive: true });
for (const make of [strum, bell, pot]) writeFileSync(join(folder, `${make.name}.wav`), wav(make()));
