import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BETWEEN_WORDS, createSilence, PATIENCE } from "./silence";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a microphone from which nothing comes", () => {
  const listen = () => {
    const told: boolean[] = [];
    const silence = createSilence((isMute) => told.push(isMute));
    silence.begin();
    return { ...silence, told };
  };

  it("is told about after a second and a half, once, and again when it is heard", () => {
    const { told, hear } = listen();
    vi.advanceTimersByTime(PATIENCE - 1);
    expect(told).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(told).toEqual([true]);
    vi.advanceTimersByTime(60_000);
    expect(told).toEqual([true]);
    hear();
    expect(told).toEqual([true, false]);
  });

  it("is not mixed up with one that is heard twenty times a second, for however long", () => {
    const { told, hear } = listen();
    for (let time = 0; time < 60_000; time += 50) {
      hear();
      vi.advanceTimersByTime(50);
    }
    expect(told).toEqual([]);
  });

  it("is told about in the middle of a recording as well, but not after every word when it is silent between words", () => {
    const { told, hear } = listen();
    hear();
    vi.advanceTimersByTime(PATIENCE);
    expect(told).toEqual([true]);
    for (let word = 0; word < 5; word += 1) {
      hear();
      vi.advanceTimersByTime(PATIENCE * 2);
    }
    expect(told).toEqual([true, false]);
    vi.advanceTimersByTime(BETWEEN_WORDS);
    expect(told).toEqual([true, false, true]);
  });

  it("may take its time to begin without being taken for one that is silent between words", () => {
    const { told, hear } = listen();
    vi.advanceTimersByTime(PATIENCE * 2);
    hear();
    vi.advanceTimersByTime(PATIENCE);
    expect(told).toEqual([true, false, true]);
  });

  it("gives way to another one that begins anew, and nothing is told after the end", () => {
    const { told, begin, hear, end } = listen();
    hear();
    vi.advanceTimersByTime(PATIENCE);
    hear();
    begin();
    vi.advanceTimersByTime(PATIENCE);
    expect(told).toEqual([true, false, true]);
    begin();
    expect(told).toEqual([true, false, true, false]);
    end();
    // The last pieces are still on their way.
    hear();
    vi.advanceTimersByTime(60_000);
    expect(told).toEqual([true, false, true, false]);
  });
});
