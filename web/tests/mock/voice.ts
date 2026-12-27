/** What the page has recorded, measured, and what it has asked for along with it. */
export interface Heard {
  seconds: number;
  /** The loudest moment, from 0 to 1. */
  peak: number;
  /** For how long nothing at all comes at the beginning. */
  silence: number;
  language: string | null;
  words: string | null;
}

/** What a page is told about a piece of what somebody says. */
export interface Taken {
  have: number;
  /** Missing when the page has it already. */
  text?: string;
  version: number;
  done?: boolean;
  loading?: boolean;
}

/** Takes pieces as the real core does: what comes twice is not taken twice, and behind a gap nothing is. */
export class Ears {
  private readonly dictations = new Map<string, { sound: number[]; language: string | null; words: string | null; text: string; version: number }>();

  /** `heard` is asked once, when everything is there. */
  take(id: string, bytes: Buffer, asked: URLSearchParams, heard: (one: Heard) => string): Taken {
    const at = Number(asked.get("at"));
    if (at === 0 && !this.dictations.has(id)) {
      this.dictations.set(id, { sound: [], language: asked.get("language"), words: asked.get("words"), text: "", version: 0 });
    }
    const dictation = this.dictations.get(id);
    if (!dictation) return { have: 0, version: 0 };
    const { sound, language, words } = dictation;
    const piece = asked.get("small") === "true" ? larger(bytes) : Array.from({ length: bytes.length / 2 }, (_, place) => bytes.readInt16LE(place * 2));
    if (at <= sound.length) for (const sample of piece.slice(sound.length - at)) sound.push(sample);
    const have = sound.length;
    if (asked.get("last") !== "true" || have < at + piece.length) {
      const text = this.along(have / 16_000);
      if (text !== dictation.text) Object.assign(dictation, { text, version: dictation.version + 1 });
      const { version } = dictation;
      return { have, text: asked.get("seen") === `${version}` ? undefined : text, version, loading: this.isLoading || undefined };
    }
    const first = sound.findIndex((sample) => sample !== 0);
    const peak = sound.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0) / 0x8000;
    const silence = (first < 0 ? have : first) / 16_000;
    return { have, text: heard({ seconds: have / 16_000, peak, silence, language, words }), version: dictation.version + 1, done: true };
  }

  /** What is understood after so many seconds, while one still speaks. */
  along: (seconds: number) => string = () => "";
  /** The model is still being read. */
  isLoading = false;

  /** One that was thrown away, or all of them: the app was started anew. */
  forget(id?: string) {
    if (id === undefined) this.dictations.clear();
    else this.dictations.delete(id);
  }

  get count() {
    return this.dictations.size;
  }
}

const STEPS = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
  157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552,
  1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
  12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

/** What the real core makes of a piece that was made smaller for the way from a phone (`crates/core/src/small.rs`). */
export function larger(small: Uint8Array): number[] {
  if (small.length === 0) return [];
  let last = new DataView(small.buffer, small.byteOffset).getInt16(0, true);
  let step = small[2]!;
  const sound = [last];
  for (const byte of small.subarray(4)) {
    for (const four of [byte & 15, byte >> 4]) {
      const change = Math.floor(((2 * (four & 7) + 1) * STEPS[step]!) / 8);
      last = Math.max(-0x8000, Math.min(0x7fff, last + (four & 8 ? -change : change)));
      step = Math.max(0, Math.min(STEPS.length - 1, step + [-1, -1, -1, -1, 2, 4, 6, 8][four & 7]!));
      sound.push(last);
    }
  }
  return small[3] === 1 ? sound.slice(0, -1) : sound;
}
