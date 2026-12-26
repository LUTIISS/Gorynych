import { afterEach, beforeEach, expect, it, vi } from "vitest";

const page = { hidden: false, listeners: [] as (() => void)[], addEventListener: (_: string, heard: () => void) => page.listeners.push(heard) };
let frames: (() => void)[] = [];

async function store() {
  const { createStore } = await import("./store");
  const store = createStore(0);
  const told: number[] = [];
  store.subscribe(() => told.push(store.get()));
  return { store, told };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  frames = [];
  Object.assign(page, { hidden: false, listeners: [] });
  vi.stubGlobal("document", page);
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => frames.push(callback));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("tells the page once for all that has come in one frame", async () => {
  const { store: words, told } = await store();
  for (let n = 1; n <= 200; n += 1) words.setSoon(n);
  expect(told).toEqual([]);
  frames.forEach((frame) => frame());
  expect(told).toEqual([200]);
});

it("draws for nobody only now and then, and for whoever comes back at once", async () => {
  const { store: words, told } = await store();
  page.hidden = true;
  for (let n = 1; n <= 100; n += 1) {
    words.setSoon(n);
    vi.advanceTimersByTime(100);
  }
  expect(told.length).toBeLessThanOrEqual(5);
  words.setSoon(101);
  page.hidden = false;
  page.listeners.forEach((heard) => heard());
  expect(told.at(-1)).toBe(101);
  // What was told is not told again by the clock that had been set.
  const times = told.length;
  vi.advanceTimersByTime(10_000);
  expect(told.length).toBe(times);
});

it("a frame that never came because the page was hidden is not waited for", async () => {
  const { store: words, told } = await store();
  words.setSoon(1);
  page.hidden = true;
  page.listeners.forEach((heard) => heard());
  expect(told).toEqual([1]);
});

it("a list that is picked out of a longer one is the same for as long as nothing has changed in it", async () => {
  const { sameWhileSame } = await import("./store");
  const same = sameWhileSame<object>();
  const [one, other] = [{}, {}];
  const first = same([one, other]);
  expect(same([one, other])).toBe(first);
  expect(same([one])).toEqual([one]);
  expect(same([one, other])).not.toBe(first);
  expect(same([])).toBe(same([]));
});
