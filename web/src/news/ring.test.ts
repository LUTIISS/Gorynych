import { expect, it, vi } from "vitest";

// Only the browser has these: the module looks at them, and this rule does not.
vi.mock("@/voice/speech", () => ({ isListening: () => false }));
vi.mock("./speaker", () => ({ maySound: () => false, play: vi.fn(), watchPresses: vi.fn() }));
const { createBell } = await import("./ring");

// The same steps as in apps/server/src/news.rs: the notices of the Mac and an open page keep the same rule.
it("however many end at once, they are heard once, and a question is heard all the same", () => {
  const mayRing = createBell();
  expect([mayRing("ready", 0), mayRing("ready", 100), mayRing("wrong", 4900)]).toEqual([true, false, false]);
  expect([mayRing("asks", 4900), mayRing("asks", 5000), mayRing("ready", 9800)]).toEqual([true, false, false]);
  expect([mayRing("wrong", 9900), mayRing("asks", 10_000)]).toEqual([true, true]);
});
