import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** What the pretended context was told to do, in order. Nothing is ever heard: there is no speaker in here. */
let done: string[];
/** The browser lets the context run from now on. */
let letRun: () => void;

beforeEach(() => {
  done = [];
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async () => new Response("sound"));
  vi.stubGlobal(
    "AudioContext",
    class {
      destination = {};
      resume = () => new Promise<void>((resolve) => (letRun = resolve));
      suspend = async () => void done.push("close");
      decodeAudioData = async () => ({});
      createBufferSource = () =>
        Object.assign(new EventTarget(), {
          connect() {},
          start(this: EventTarget) {
            done.push("sound");
            setTimeout(() => this.dispatchEvent(new Event("ended")), 900);
          },
        });
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("the speakers are open only while something sounds, and two at once close them together", async () => {
  const { play } = await import("./speaker");
  const first = play("ready");
  letRun();
  await vi.advanceTimersByTimeAsync(500);
  const second = play("asks");
  letRun();
  await vi.advanceTimersByTimeAsync(500);
  await first;
  expect(done).toEqual(["sound", "sound"]);
  await vi.advanceTimersByTimeAsync(500);
  await second;
  expect(done).toEqual(["sound", "sound", "close"]);
});

it("a sound that a call has kept for a minute is left out, and the next one is heard", async () => {
  const { play } = await import("./speaker");
  const late = play("asks", 3000);
  await vi.advanceTimersByTimeAsync(60_000);
  letRun();
  await late;
  expect(done).toEqual(["close"]);
  void play("asks", 3000);
  letRun();
  await vi.advanceTimersByTimeAsync(0);
  expect(done).toEqual(["close", "sound"]);
});
