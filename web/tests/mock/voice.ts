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

/** Reads the file as the real core wants it: one channel, 16 bits, 16 000 times a second. Anything else is a mistake of the page. */
export function listen(sound: Buffer, asked: URLSearchParams): Heard {
  const is = {
    file: sound.toString("latin1", 0, 4) + sound.toString("latin1", 8, 16) + sound.toString("latin1", 36, 40),
    channels: sound.readUInt16LE(22),
    rate: sound.readUInt32LE(24),
    bits: sound.readUInt16LE(34),
    size: sound.readUInt32LE(40),
  };
  const wanted = { file: "RIFFWAVEfmt data", channels: 1, rate: 16_000, bits: 16, size: sound.length - 44 };
  if (JSON.stringify(is) !== JSON.stringify(wanted)) throw new Error(`not the sound that Whisper reads: ${JSON.stringify(is)}`);
  let peak = 0;
  let silence = is.size;
  for (let at = 44; at < sound.length; at += 2) {
    const sample = Math.abs(sound.readInt16LE(at));
    peak = Math.max(peak, sample);
    if (sample > 0) silence = Math.min(silence, at - 44);
  }
  return {
    seconds: is.size / 32_000,
    peak: peak / 0x8000,
    silence: silence / 32_000,
    language: asked.get("language"),
    words: asked.get("words"),
  };
}
