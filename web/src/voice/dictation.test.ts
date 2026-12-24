import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDictation, LONGEST } from "./dictation";
import type { Listener } from "./recorder";

/** A pretend microphone and a pretend Mac. Each waits until the test lets it go on. */
function desk() {
  const written: string[] = [];
  const sounds: Blob[] = [];
  let listener: Listener | undefined;
  let mic = { on: false, answer: (_error?: unknown) => {} };
  let mac = (_words: string | Error) => {};
  const dictation = createDictation({
    record: (own, calledOff) =>
      new Promise((resolve, reject) => {
        listener = own;
        const answer = (error?: unknown) => {
          if (error) return reject(error);
          // As the real one: whoever has gone away meanwhile does not keep it.
          if (calledOff.aborted) return reject(calledOff.reason);
          mic.on = true;
          calledOff.addEventListener("abort", () => (mic.on = false));
          resolve(async () => {
            mic.on = false;
            return new Blob([`sound ${sounds.length + 1}`]);
          });
        };
        mic = { on: false, answer };
      }),
    hear: (sound, calledOff) =>
      new Promise((resolve, reject) => {
        sounds.push(sound);
        calledOff.addEventListener("abort", () => reject(calledOff.reason));
        mac = (words) => (typeof words === "string" ? resolve(words) : reject(words));
      }),
    write: (words) => written.push(words),
    reason: (error) => ({ problem: (error as Error).message }),
    heard: () => {},
  });
  const rest = () => vi.advanceTimersByTimeAsync(0);
  return {
    dictation,
    written,
    sounds,
    get phase() {
      return dictation.phase.get();
    },
    get on() {
      return mic.on;
    },
    say: (seconds = 2) => listener!.heard(0.5, seconds),
    unplug: () => listener!.lost(),
    async allow(error?: unknown) {
      mic.answer(error);
      await rest();
    },
    async answer(words: string | Error) {
      mac(words);
      await rest();
    },
    rest,
    /** Speaks for a while and ends. */
    async speak() {
      void dictation.begin();
      await this.allow();
      this.say();
      void dictation.finish();
      await rest();
    },
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a dictation", () => {
  it("goes from a press to words, and the microphone is on only in between", async () => {
    const d = desk();
    void d.dictation.begin();
    expect(d.phase.name).toBe("starting");
    await d.allow();
    expect([d.phase.name, d.on]).toEqual(["recording", true]);
    d.say();
    void d.dictation.finish();
    await d.rest();
    expect([d.phase.name, d.on]).toEqual(["writing", false]);
    await d.answer("Привет.");
    expect(d.phase.name).toBe("idle");
    expect(d.written).toEqual(["Привет."]);
  });

  it("throws everything away when it is called off, at any moment", async () => {
    const d = desk();
    void d.dictation.begin();
    d.dictation.cancel();
    // The person says yes to the browser only now.
    await d.allow();
    expect([d.phase.name, d.on]).toEqual(["idle", false]);

    void d.dictation.begin();
    await d.allow();
    d.say();
    d.dictation.cancel();
    await d.rest();
    expect([d.phase.name, d.on]).toEqual(["idle", false]);

    await d.speak();
    d.dictation.cancel();
    await d.answer("Поздно.");
    expect(d.phase.name).toBe("idle");
    expect(d.written).toEqual([]);
    expect(d.sounds).toHaveLength(1);
  });

  it("begins only once", async () => {
    const d = desk();
    void d.dictation.begin();
    await d.allow();
    void d.dictation.begin();
    expect(d.phase.name).toBe("recording");
    d.say();
    void d.dictation.finish();
    void d.dictation.finish();
    void d.dictation.begin();
    await d.rest();
    expect(d.phase.name).toBe("writing");
    expect(d.sounds).toHaveLength(1);
  });

  it("keeps the sound when the Mac could not write it down, and sends the same one again", async () => {
    const d = desk();
    await d.speak();
    await d.answer(new Error("Нет связи с Mac."));
    expect(d.phase).toEqual({ name: "problem", problem: "Нет связи с Mac." });
    void d.dictation.again();
    expect(d.phase.name).toBe("writing");
    await d.rest();
    await d.answer("Нашлось.");
    expect(d.written).toEqual(["Нашлось."]);
    expect(d.sounds).toHaveLength(2);
    expect(d.sounds[1]).toBe(d.sounds[0]);
  });

  it("says why there is no microphone, and tries again from the beginning", async () => {
    const d = desk();
    void d.dictation.begin();
    await d.allow(new Error("Микрофон не найден"));
    expect(d.phase).toEqual({ name: "problem", problem: "Микрофон не найден" });
    void d.dictation.again();
    expect(d.phase.name).toBe("starting");
    await d.allow();
    expect(d.phase.name).toBe("recording");
  });

  it("says that nothing was heard, and forgets about it after a while", async () => {
    const d = desk();
    await d.speak();
    await d.answer("  ");
    expect(d.phase.name).toBe("silent");
    await vi.advanceTimersByTimeAsync(5000);
    expect(d.phase.name).toBe("idle");

    // A slip of the hand is not worth asking the Mac.
    void d.dictation.begin();
    await d.allow();
    d.say(0.1);
    void d.dictation.finish();
    await d.rest();
    expect(d.phase.name).toBe("silent");
    expect(d.sounds).toHaveLength(1);
    // And it does not stand in the way of the next one.
    void d.dictation.begin();
    await d.allow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(d.phase.name).toBe("recording");
  });

  it("writes down what there is when the microphone goes by itself, or when it becomes too long", async () => {
    const d = desk();
    void d.dictation.begin();
    await d.allow();
    d.say();
    d.unplug();
    await d.rest();
    await d.answer("Сколько успел.");
    expect(d.written).toEqual(["Сколько успел."]);

    void d.dictation.begin();
    await d.allow();
    d.say(LONGEST - 1);
    expect(d.phase.name).toBe("recording");
    d.say(LONGEST);
    await d.rest();
    expect([d.phase.name, d.on]).toEqual(["writing", false]);
  });

  it("ends without a word when the hand was quicker than the microphone", async () => {
    const d = desk();
    void d.dictation.begin();
    void d.dictation.finish();
    await d.allow();
    expect([d.phase.name, d.on]).toEqual(["idle", false]);
    expect(d.sounds).toHaveLength(0);
  });
});
