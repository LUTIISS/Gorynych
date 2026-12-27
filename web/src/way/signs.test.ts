import { describe, expect, it } from "vitest";
import { Problem } from "@/api/request";
import type { Ending } from "@/api/types";
import { endingOf, type Signs, stepsOf, type Verdict, verdictOf } from "./signs";

const NOON = Date.parse("2026-12-25T12:00:00Z");

/** As `send` in api/request.ts wraps what the browser says. */
const lost = (cause: unknown) => new Problem("no_connection", "Mac не отвечает", { cause });

describe("how a question to the Mac has ended", () => {
  // Safari has the same words for everything that goes wrong on the way.
  const failed = new TypeError("Load failed");
  it.each<[string, unknown, number, Ending]>([
    ["nobody takes the connection, or the name leads nowhere", lost(failed), 90, "refused"],
    ["the entrance of Tailscale took it and did not reach the Mac", lost(failed), 10_000, "broken"],
    ["nothing has come as long as a question waits", lost(new DOMException("signal timed out", "TimeoutError")), 15_000, "silent"],
    ["the keeper of the address answers in the place of Gorynych", new Problem("busy", ""), 8100, "busy"],
    ["the page of a hotel", lost(new Error("not an answer of the Mac")), 200, "wrong"],
    ["a server that is not ours", new Problem("http_502", ""), 200, "wrong"],
  ])("%s", (_, error, took, ending) => expect(endingOf(error, took)).toBe(ending));
});

describe("the step at which the way ends", () => {
  const well: Signs = { isOnline: true, internet: true, tailscale: true };
  const heard = (hoursAgo: number, onBattery: boolean) => ({ at: NOON - hoursAgo * 3_600_000, onBattery });
  it.each<[string, Signs, Verdict]>([
    ["a phone in flight mode", { isOnline: false, internet: false, tailscale: false, mac: "refused" }, "offline"],
    ["which knows it before anybody was asked", { isOnline: false }, "offline"],
    ["an app that only believes that it is offline", { ...well, isOnline: false, mac: "silent" }, "silent"],
    ["while the others have not answered yet", { isOnline: true, internet: true, mac: "refused" }, "looking"],
    ["a cellar with one bar of signal", { isOnline: true, internet: false, tailscale: false, mac: "silent" }, "no_internet"],
    ["a net that lets everybody through but Tailscale", { ...well, tailscale: false, mac: "refused" }, "no_tailscale"],
    ["a net that hides Apple and nothing else", { ...well, internet: false, mac: "silent" }, "silent"],
    ["a VPN on the phone", { ...well, mac: "refused" }, "refused"],
    ["a Mac that was on the charger an hour ago", { ...well, mac: "refused", heard: heard(1, false) }, "refused"],
    ["a Mac that was on its battery an hour ago", { ...well, mac: "refused", heard: heard(1, true) }, "asleep"],
    ["what it ran on last week says nothing", { ...well, mac: "silent", heard: heard(170, true) }, "silent"],
    ["a Mac without a net", { ...well, mac: "broken" }, "silent"],
    ["a Mac with too much to do", { ...well, mac: "busy", heard: heard(1, true) }, "busy"],
    ["somebody who has left the house, with the address that is good at home", { ...well, isNear: true, mac: "refused", heard: heard(3, false) }, "away"],
    ["at home, where nobody asks Tailscale", { isOnline: true, internet: true, isNear: true, mac: "silent" }, "away"],
    ["at home, and the Mac was on its battery a moment ago", { ...well, isNear: true, mac: "silent", heard: heard(0.2, true) }, "asleep"],
    ["at home, in flight mode", { isOnline: false, internet: false, isNear: true, mac: "refused" }, "offline"],
    ["at home, and nobody has asked the Mac yet", { isOnline: true, isNear: true }, "looking"],
    ["the Mac answers, and nothing larger gets through", { ...well, mac: "answered" }, "slow"],
    ["the Wi-Fi of a hotel", { ...well, internet: false, mac: "wrong" }, "stranger"],
  ])("%s", (_, signs, verdict) => expect(verdictOf(signs, NOON)).toBe(verdict));
});

describe("the steps from the phone to the Mac", () => {
  const marks = (signs: Signs, isTrying = false) => Object.values(stepsOf(signs, isTrying)).join(" ");
  it.each<[string, Signs, string]>([
    ["no net at all", { isOnline: false, mac: "refused" }, "bad unknown unknown unknown"],
    ["a net that leads nowhere", { isOnline: true, internet: false, tailscale: false, mac: "refused" }, "bad unknown unknown unknown"],
    ["a net without Tailscale", { isOnline: true, internet: true, tailscale: false, mac: "refused" }, "good bad unknown unknown"],
    ["a net that hides Apple", { isOnline: true, internet: false, tailscale: true, mac: "silent" }, "good good bad unknown"],
    ["a VPN on the phone", { isOnline: true, internet: true, tailscale: true, mac: "refused" }, "good good bad unknown"],
    ["a Mac with too much to do", { isOnline: true, mac: "busy" }, "good good good good"],
    ["the Wi-Fi of a hotel", { isOnline: true, internet: false, tailscale: false, mac: "wrong" }, "unknown unknown bad unknown"],
    ["while the others have not answered yet", { isOnline: true, mac: "refused" }, "going going unknown unknown"],
  ])("%s", (_, signs, wanted) => expect(marks(signs)).toBe(wanted));

  it("are all at work again while the person tries once more", () => {
    expect(marks({ isOnline: true, internet: true, tailscale: true, mac: "refused" }, true)).toBe("good good going unknown");
  });

  it("never have two crosses, or nobody would know where to begin", () => {
    const answers = [undefined, true, false];
    const macs = [undefined, "answered", "refused", "broken", "silent", "busy", "wrong"] as const;
    for (const isOnline of [true, false])
      for (const internet of answers)
        for (const tailscale of answers)
          for (const mac of macs) {
            const signs = { isOnline, internet, tailscale, mac };
            expect(marks(signs).split("bad").length, JSON.stringify(signs)).toBeLessThanOrEqual(2);
          }
  });
});
