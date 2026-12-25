import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Diary } from "@/api/types";

let mod: typeof import("./way");
let { Problem }: typeof import("@/api/request") = await import("@/api/request");
/** Who is there. A question to anybody else never ends. */
const there = new Map<string, boolean>();
const asked: { address: string; how: RequestInit }[] = [];
/** What the Mac was told. */
const told: Diary[] = [];
let isMacDeaf = false;
/** What lies on the phone. */
const kept = new Map<string, string>();

const APPLE = "www.apple.com";
const RELAY = "derp1.tailscale.com";

async function open() {
  vi.resetModules();
  ({ Problem } = await import("@/api/request"));
  mod = await import("./way");
}

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-25T12:00:00Z") });
  there.clear();
  asked.length = 0;
  told.length = 0;
  isMacDeaf = false;
  kept.clear();
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", (address: string, how: RequestInit) => {
    if (address === "/api/outside/misses") {
      if (isMacDeaf) return Promise.reject(new TypeError("Load failed"));
      told.push(JSON.parse(how.body as string));
      return Promise.resolve(Response.json({}));
    }
    asked.push({ address, how });
    const answer = there.get(new URL(address).host);
    if (answer === undefined) return new Promise(() => {});
    return answer ? Promise.resolve(new Response()) : Promise.reject(new TypeError("Load failed"));
  });
  const store = {
    match: async (name: string) => (kept.has(name) ? new Response(kept.get(name)) : undefined),
    put: async (name: string, answer: Response) => void kept.set(name, await answer.text()),
  };
  vi.stubGlobal("caches", { open: async () => store, match: store.match });
  await open();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const refused = () => new Problem("no_connection", "", { cause: new TypeError("Load failed") });
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it("asks others only when the Mac is missing, says nothing to them, and does not ask all the time", async () => {
  there.set(APPLE, true).set(RELAY, false);
  mod.asksTheMac()(refused());
  await pass(0);
  // Most breaks are over before anybody notices.
  expect(asked).toHaveLength(0);
  mod.lostTheMac(true);
  await pass(0);
  expect(asked.map(({ address }) => new URL(address).host)).toEqual([APPLE, RELAY]);
  for (const { how } of asked) {
    expect(how).toMatchObject({ mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
    expect(how.body).toBeUndefined();
  }
  expect(mod.way.get()).toMatchObject({ mac: "refused", internet: true, tailscale: false });

  for (let turn = 0; turn < 8; turn += 1) {
    await pass(8000);
    mod.asksTheMac()(refused());
  }
  // For a minute.
  expect(asked.length).toBeLessThanOrEqual(8);

  mod.lostTheMac(false);
  expect(mod.way.get()).toMatchObject({ internet: undefined, tailscale: undefined });
  const before = asked.length;
  await pass(60_000);
  expect(asked).toHaveLength(before);
});

it("speaks to nobody but the two whom the service allows", () => {
  const rules = readFileSync(new URL("../../../apps/server/src/page.rs", import.meta.url), "utf8");
  const allowed = /const OTHERS: &str = "([^"]+)"/.exec(rules)![1]!.split(" ");
  mod.lostTheMac(true);
  expect(asked.map(({ address }) => new URL(address).origin).toSorted()).toEqual(allowed.toSorted());
});

it("shows that a try was made, although the refusal comes within a moment", async () => {
  there.set(APPLE, true).set(RELAY, true);
  mod.lostTheMac(true);
  mod.asksTheMac()(refused());
  await pass(1000);
  const before = mod.way.get().asked;
  let asks = 0;
  const press = () =>
    mod.tryTheWay(() => {
      asks += 1;
      mod.asksTheMac()(refused());
    });
  void press();
  // A second press in the meantime is no second try.
  void press();
  await pass(500);
  expect(mod.way.get().isTrying).toBe(true);
  await pass(500);
  expect(mod.way.get().isTrying).toBe(false);
  expect(asks).toBe(1);
  expect(mod.way.get().asked).toBeGreaterThan(before!);
});

it("waits for the end of a try as long as the Mac is silent", async () => {
  there.set(APPLE, true).set(RELAY, true);
  mod.lostTheMac(true);
  void mod.tryTheWay(() => {
    const hasEnded = mod.asksTheMac();
    setTimeout(() => hasEnded(refused()), 15_000);
  });
  await pass(14_000);
  expect(mod.way.get().isTrying).toBe(true);
  await pass(1000);
  expect(mod.way.get().isTrying).toBe(false);
});

it("knows what the Mac ran on when it was heard last, also after the phone has closed the app", async () => {
  mod.macRunsOn(true);
  await pass(60_000);
  mod.heardTheMac();
  mod.putAside();
  await pass(0);
  const at = Date.now();
  await open();
  await pass(3_600_000);
  mod.lostTheMac(true);
  await pass(0);
  expect(mod.way.get().heard).toEqual({ at, onBattery: true });
});

it("knows it to the minute also when iOS has ended the page without a word", async () => {
  mod.macRunsOn(true);
  let writes = 0;
  const { set } = kept;
  kept.set = (...one) => {
    writes += 1;
    return set.apply(kept, one);
  };
  // The Mac speaks all the time, and a phone does not write all the time.
  for (let second = 0; second < 150; second += 1) {
    await pass(1000);
    mod.heardTheMac();
  }
  await pass(0);
  expect(writes).toBeLessThanOrEqual(3);
  const at = Date.now();
  await open();
  mod.lostTheMac(true);
  await pass(0);
  const { heard } = mod.way.get();
  expect(heard).toMatchObject({ onBattery: true });
  expect(at - heard!.at).toBeLessThan(60_000);
});

describe("the diary of a phone", () => {
  /** The Mac refuses again and again, as the connection asks (src/state/connection.ts). */
  async function misses(seconds: number) {
    mod.asksTheMac()(refused());
    await pass(5000);
    mod.lostTheMac(true);
    for (let passed = 5; passed < seconds; passed += 8) {
      await pass(Math.min(8, seconds - passed) * 1000);
      mod.asksTheMac()(refused());
    }
    await pass(0);
  }
  /** It answers, and the first thing that comes is the whole state. */
  async function comesBack() {
    mod.heardTheMac();
    mod.lostTheMac(false);
    await mod.tellTheMac();
    await pass(0);
  }
  const lengths = ({ misses }: Diary) => misses.map(({ from, to }) => (Date.parse(to) - Date.parse(from)) / 1000);

  beforeEach(() => void there.set(APPLE, true).set(RELAY, true));

  it("is handed over with the next connection: when, for how long, how it failed, and at which step", async () => {
    const began = new Date().toISOString();
    await misses(1021);
    expect(told).toHaveLength(0);
    await comesBack();
    expect(told).toHaveLength(1);
    expect(told[0]!.misses).toEqual([{ from: began, to: new Date().toISOString(), why: "refused", how: "refused" }]);
    // Once is enough.
    await comesBack();
    expect(told).toHaveLength(1);
  });

  it("has nothing about a break that nobody has noticed", async () => {
    mod.asksTheMac()(refused());
    await pass(3000);
    mod.heardTheMac();
    await pass(600_000);
    await misses(13);
    await comesBack();
    // Not from the first of them on.
    expect(lengths(told[0]!)).toEqual([13]);
  });

  it("survives a page that iOS has ended in the middle of it, and a Mac that does not take it", async () => {
    await misses(29);
    mod.putAside();
    await open();
    await pass(3_600_000);
    await misses(21);
    isMacDeaf = true;
    await comesBack();
    expect(told).toHaveLength(0);
    isMacDeaf = false;
    await open();
    await comesBack();
    expect(lengths(told[0]!)).toEqual([29, 21]);
  });

  it("does not count the time while the phone lay in a pocket", async () => {
    await misses(13);
    mod.putAside();
    await pass(1_800_000);
    // Back again, and it is refused as before.
    mod.asksTheMac()(refused());
    await pass(8000);
    mod.asksTheMac()(refused());
    await pass(0);
    await comesBack();
    expect(lengths(told[0]!)).toEqual([13, 8]);
  });
});
