/** What Whisper listens to: one channel, so many times a second, 16 bits. */
export const RATE = 16_000;

/** How many waves of the filter lie on each side of a sample. More is cleaner and takes longer. */
const WAVES = 24;
/** The filter begins a little below the edge, because it is not a wall. */
const EDGE = 0.9;

const NOTHING = new Float32Array(0);

export interface Resampler {
  /** Takes the next piece, of any length, and gives as much as can be told by now. */
  push(piece: Float32Array): Float32Array;
  /** The rest, when nothing more comes. */
  end(): Float32Array;
}

/**
 * From the rate of the microphone to another one, piece by piece: half an hour at the full rate would not fit into the
 * memory of a phone. Whatever the lower rate cannot hold is filtered out first, or the hiss of "с" and "ш" would come back
 * as a tone that nobody has made.
 */
export function createResampler(from: number, to = RATE): Resampler {
  if (from === to) return { push: (piece) => piece, end: () => NOTHING };

  // A sample of the result lies between two of the source, and there are only so many places it can lie at.
  const common = greatestCommon(from, to);
  const [places, stride] = [to / common, from / common];
  const width = Math.min(1, to / from) * EDGE;
  const reach = Math.ceil(WAVES / width);
  const filters: Float32Array[] = [];

  // Before the beginning there was silence.
  let held = new Float32Array(reach);
  let first = -reach;
  let made = 0;

  const push = (piece: Float32Array) => {
    const joined = new Float32Array(held.length + piece.length);
    joined.set(held);
    joined.set(piece, held.length);
    const end = first + joined.length;
    const result: number[] = [];
    let middle = Math.floor((made * stride) / places);
    for (; middle + reach < end; middle = Math.floor((made * stride) / places)) {
      const place = (made * stride) % places;
      const filter = (filters[place] ??= filterAt(place / places, width, reach));
      const offset = middle - reach - first;
      let sum = 0;
      for (let at = 0; at < filter.length; at += 1) sum += filter[at]! * joined[offset + at]!;
      result.push(sum);
      made += 1;
    }
    held = joined.slice(middle - reach - first);
    first = middle - reach;
    return Float32Array.from(result);
  };

  return { push, end: () => push(new Float32Array(reach)) };
}

function greatestCommon(a: number, b: number): number {
  return b === 0 ? a : greatestCommon(b, a % b);
}

/** A sinc under a Blackman window, moved by a part of a sample. */
function filterAt(shift: number, width: number, reach: number): Float32Array {
  const filter = new Float32Array(2 * reach + 1);
  let sum = 0;
  for (let at = 0; at < filter.length; at += 1) {
    const time = at - reach - shift;
    const turn = Math.PI * width * time;
    const place = (time / (reach + 1)) * Math.PI;
    const window = 0.42 + 0.5 * Math.cos(place) + 0.08 * Math.cos(2 * place);
    filter[at] = (turn === 0 ? 1 : Math.sin(turn) / turn) * window;
    sum += filter[at]!;
  }
  // As loud after it as before.
  return filter.map((value) => value / sum);
}

export function to16Bits(samples: Float32Array): Int16Array<ArrayBuffer> {
  return Int16Array.from(samples, (sample) => {
    const within = Math.max(-1, Math.min(1, sample));
    return Math.round(within * (within < 0 ? 0x8000 : 0x7fff));
  });
}

/** How loud speech should be for Whisper, and by how much a quiet one may be raised to that. In decibels. */
const SPEECH = -20;
const MOST = 36;
/** So many of the loudest pieces may be a knock on the table: half a second of them, but not more than a tenth of all. */
const KNOCKS = 10;

/**
 * Raises what is too quiet, or Whisper takes it for silence: said from afar, or into a microphone that is turned down. How
 * loud the speech is, its loudest pieces tell. The pieces themselves are changed: half an hour of them does not fit into a
 * phone twice.
 */
export function louder(pieces: Int16Array<ArrayBuffer>[]): Int16Array<ArrayBuffer>[] {
  const levels = pieces.map(loudnessOf).sort((a, b) => b - a);
  const speech = levels[Math.min(KNOCKS, Math.floor(levels.length / 10))] ?? SPEECH;
  const gain = 10 ** (Math.min(MOST, SPEECH - speech) / 20);
  if (gain > 1) for (const piece of pieces) piece.forEach((sample, at) => (piece[at] = within(sample * gain)));
  return pieces;
}

const within = (sample: number) => Math.max(-0x8000, Math.min(0x7fff, Math.round(sample)));

/** In decibels under the loudest there can be. There may be a piece with nothing in it. */
function loudnessOf(piece: Int16Array): number {
  const sum = piece.reduce((sum, sample) => sum + sample * sample, 0);
  return 10 * Math.log10(sum / Math.max(1, piece.length) / 0x8000 ** 2);
}

const HEADER = 44;

/** A WAV file. Its numbers lie in memory just as the file wants them: every device that has a browser counts this way. */
export function wavOf(pieces: Int16Array<ArrayBuffer>[], rate = RATE): Blob {
  const size = pieces.reduce((sum, piece) => sum + piece.byteLength, 0);
  const header = new DataView(new ArrayBuffer(HEADER));
  const word = (at: number, letters: string) =>
    [...letters].forEach((letter, place) => header.setUint8(at + place, letter.charCodeAt(0)));
  word(0, "RIFF");
  header.setUint32(4, HEADER - 8 + size, true);
  word(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, rate, true);
  header.setUint32(28, rate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  word(36, "data");
  header.setUint32(40, size, true);
  return new Blob([header, ...pieces], { type: "audio/wav" });
}

/** Not a trace of a sound. A microphone that runs has at least a hiss of its own, even in a silent room. */
export const isNothing = (samples: Float32Array) => samples.every((sample) => sample === 0);

/** In decibels under the loudest there can be: a quiet room, and a voice close by. */
const QUIET = -55;
const LOUD = -12;

/** How loud it is to an ear, from 0 to 1. */
export function levelOf(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const loudness = 10 * Math.log10(sum / samples.length);
  return Math.max(0, Math.min(1, (loudness - QUIET) / (LOUD - QUIET)));
}
