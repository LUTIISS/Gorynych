import { describe, expect, it } from "vitest";
import { createResampler, levelOf, RATE, to16Bits, wavOf } from "./sound";

/** A second of one tone. */
const tone = (hertz: number, rate: number, volume = 0.5, seconds = 1) =>
  Float32Array.from({ length: rate * seconds }, (_, at) => volume * Math.sin((2 * Math.PI * hertz * at) / rate));

const joined = (pieces: Float32Array[]) => Float32Array.from(pieces.flatMap((piece) => [...piece]));

function resampled(samples: Float32Array, from: number, piece = samples.length) {
  const resampler = createResampler(from);
  const pieces: Float32Array[] = [];
  for (let at = 0; at < samples.length; at += piece) pieces.push(resampler.push(samples.slice(at, at + piece)));
  return joined([...pieces, resampler.end()]);
}

/** How much of one tone there is, whatever moment it begins at. */
function amount(samples: Float32Array, hertz: number, rate = RATE): number {
  // Away from both ends, where the sound begins and stops.
  const part = samples.slice(2000, samples.length - 2000);
  let [real, unreal] = [0, 0];
  part.forEach((sample, at) => {
    real += sample * Math.cos((2 * Math.PI * hertz * at) / rate);
    unreal += sample * Math.sin((2 * Math.PI * hertz * at) / rate);
  });
  return (2 * Math.hypot(real, unreal)) / part.length;
}

describe("a sound at another rate", () => {
  it("is as long and as loud as before, from any microphone", () => {
    for (const rate of [8000, 16_000, 22_050, 24_000, 44_100, 48_000, 96_000]) {
      const result = resampled(tone(440, rate), rate);
      expect(Math.abs(result.length - RATE), `${rate}`).toBeLessThanOrEqual(1);
      expect(amount(result, 440), `${rate}`).toBeCloseTo(0.5, 2);
    }
  });

  it("keeps what speech is made of", () => {
    for (const hertz of [100, 1000, 3000, 6000]) expect(amount(resampled(tone(hertz, 48_000), 48_000), hertz)).toBeCloseTo(0.5, 1);
  });

  it("has nothing in it that was not said: what is too high goes, and does not come back lower", () => {
    // Without a filter 15 000 Hz would be heard as 1000.
    const result = resampled(tone(15_000, 48_000), 48_000);
    expect(amount(result, 1000)).toBeLessThan(0.001);
    expect(Math.max(...result.slice(2000, -2000).map(Math.abs))).toBeLessThan(0.001);
    expect(amount(resampled(tone(10_000, 44_100), 44_100), 6000)).toBeLessThan(0.001);
  });

  it("does not depend on the pieces it comes in", () => {
    const sound = tone(700, 44_100);
    const whole = resampled(sound, 44_100);
    const cut = resampled(sound, 44_100, 128);
    expect(cut.length).toBe(whole.length);
    expect(Math.max(...cut.map((sample, at) => Math.abs(sample - whole[at]!)))).toBeLessThan(1e-6);
  });

  it("passes through untouched when it is right already", () => {
    const sound = tone(440, RATE);
    expect(resampled(sound, RATE)).toEqual(sound);
  });
});

describe("the WAV file", () => {
  it("says what the Mac expects, and has every sample", async () => {
    const file = wavOf([Int16Array.of(0, 1, -1), Int16Array.of(32_767, -32_768)]);
    expect(file.type).toBe("audio/wav");
    const bytes = await file.arrayBuffer();
    const view = new DataView(bytes);
    const word = (at: number) => String.fromCharCode(...new Uint8Array(bytes, at, 4));
    expect([word(0), word(8), word(12), word(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    // Plain samples, one channel, 16 000 a second, two bytes each.
    expect([view.getUint16(20, true), view.getUint16(22, true), view.getUint16(34, true)]).toEqual([1, 1, 16]);
    expect([view.getUint32(24, true), view.getUint32(28, true)]).toEqual([16_000, 32_000]);
    expect([view.getUint32(4, true), view.getUint32(40, true)]).toEqual([bytes.byteLength - 8, 10]);
    expect([44, 46, 48, 50, 52].map((at) => view.getInt16(at, true))).toEqual([0, 1, -1, 32_767, -32_768]);
  });

  it("does not turn over when it is too loud", () => {
    expect([...to16Bits(Float32Array.of(0, 1, -1, 1.7, -3, 0.5))]).toEqual([0, 32_767, -32_768, 32_767, -32_768, 16_384]);
  });
});

describe("the level", () => {
  it("is nothing in silence, full for a loud voice, and in between grows with the sound", () => {
    expect(levelOf(new Float32Array(800))).toBe(0);
    expect(levelOf(new Float32Array(0))).toBe(0);
    expect(levelOf(tone(200, RATE, 0.0005))).toBe(0);
    expect(levelOf(tone(200, RATE, 1))).toBe(1);
    const steps = [0.005, 0.02, 0.08, 0.3].map((volume) => levelOf(tone(200, RATE, volume)));
    expect(steps).toEqual(steps.toSorted((a, b) => a - b));
    // Quiet speech is to be seen already.
    expect(steps[1]).toBeGreaterThan(0.25);
  });
});
