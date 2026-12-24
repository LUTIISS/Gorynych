/** How far the next sample can be from the last one, in steps that grow with the sound. */
const STEPS = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
  157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552,
  1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
  12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];
/** Where to go in them after a small difference and after a large one. */
const MOVES = [-1, -1, -1, -1, 2, 4, 6, 8];

/** The first sample in two bytes, the step it begins with, and a one when the last half of the last byte means nothing. */
const HEAD = 4;

/**
 * A quarter of the size, for the way from a phone: four bits for the difference to the sample before (IMA ADPCM). Opus would
 * be smaller still, but only newer browsers have it, each in its own way, and the requests around the pieces weigh as much as
 * they do. Every piece stands for itself, so any of them can be sent again. The Mac makes sound of it in
 * `crates/core/src/small.rs`.
 */
export function smaller(sound: Int16Array): Uint8Array<ArrayBuffer> {
  if (sound.length === 0) return new Uint8Array(0);
  const small = new Uint8Array(HEAD + Math.ceil((sound.length - 1) / 2));
  let last = sound[0]!;
  // As large as the first differences are, or the first word would begin with a crackle.
  const usual = sound.subarray(1, 33).reduce((sum, sample, at) => sum + Math.abs(sample - sound[at]!), 0) / 32;
  let step = Math.max(0, STEPS.findLastIndex((size) => size <= usual));
  new DataView(small.buffer).setInt16(0, last, true);
  small[2] = step;
  small[3] = (sound.length - 1) % 2;
  for (let at = 1; at < sound.length; at += 1) {
    const difference = sound[at]! - last;
    const size = STEPS[step]!;
    const code = Math.min(7, Math.floor((Math.abs(difference) * 4) / size));
    const change = Math.floor(((2 * code + 1) * size) / 8);
    last = Math.max(-0x8000, Math.min(0x7fff, last + (difference < 0 ? -change : change)));
    step = Math.max(0, Math.min(STEPS.length - 1, step + MOVES[code]!));
    const four = code | (difference < 0 ? 8 : 0);
    small[HEAD + ((at - 1) >> 1)]! |= at % 2 === 1 ? four : four << 4;
  }
  return small;
}
