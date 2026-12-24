import { describe, expect, it } from "vitest";
import { createResampler, isNothing, levelOf, RATE, to16Bits } from "./sound";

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

describe("16 bits", () => {
  it("do not turn over when it is too loud", () => {
    expect([...to16Bits(Float32Array.of(0, 1, -1, 1.7, -3, 0.5))]).toEqual([0, 32_767, -32_768, 32_767, -32_768, 16_384]);
  });
});

describe("nothing at all", () => {
  it("is not the same as the quietest sound there is", () => {
    expect(isNothing(new Float32Array(2400))).toBe(true);
    expect(isNothing(Float32Array.of(0, -0, 0))).toBe(true);
    // One step of 24 bits, somewhere in the piece.
    expect(isNothing(new Float32Array(2400).fill(2 ** -23, 1000, 1001))).toBe(false);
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
