import { describe, expect, it } from "vitest";
import { larger } from "../../tests/mock/voice";
import { smaller } from "./small";
import { RATE } from "./sound";

/** Something like a voice: a few tones that swell and fade. */
const voice = (volume: number, seconds = 1) =>
  Int16Array.from({ length: RATE * seconds }, (_, at) => {
    const time = (at / RATE) * 2 * Math.PI;
    const swell = 0.5 + 0.5 * Math.sin(time * 3);
    return Math.round(volume * swell * (Math.sin(time * 180) + 0.5 * Math.sin(time * 900) + 0.2 * Math.sin(time * 2600)) * 0.5);
  });

/** How much louder the sound is than what was lost, in decibels. */
function clean(sound: Int16Array): number {
  const back = larger(smaller(sound));
  expect(back).toHaveLength(sound.length);
  const power = (values: number[]) => values.reduce((sum, value) => sum + value * value, 0);
  return 10 * Math.log10(power([...sound]) / power([...sound].map((value, at) => value - back[at]!)));
}

describe("sound for the way from a phone", () => {
  it("takes a quarter of the room and is still clean, loud or quiet", () => {
    expect(smaller(voice(20_000)).length).toBe(4 + Math.ceil((RATE - 1) / 2));
    for (const volume of [30_000, 5000, 800]) expect(clean(voice(volume)), `${volume}`).toBeGreaterThan(20);
  });

  it("comes back with every sample, however many there are", () => {
    for (const length of [1, 2, 3, 4, 799, 800]) expect(larger(smaller(voice(9000).subarray(500, 500 + length)))).toHaveLength(length);
    expect(smaller(new Int16Array(0))).toHaveLength(0);
  });

  it("begins right where it is cut, without a crackle", () => {
    const sound = voice(20_000);
    const back = larger(smaller(sound.subarray(2000, 2100)));
    const worst = Math.max(...back.slice(0, 20).map((value, at) => Math.abs(value - sound[2000 + at]!)));
    expect(worst).toBeLessThan(1500);
  });

  it("is what the Mac expects", () => {
    expect([...smaller(Int16Array.of(100, 160, 90, -700, -650, 12, 32_767))]).toEqual([100, 0, 52, 0, 0x80, 0x0b, 0x73]);
  });
});
