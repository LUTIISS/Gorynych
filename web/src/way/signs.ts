import { Problem } from "@/api/request";
import type { Ending, WayEnds } from "@/api/types";
import type { State } from "./step";

/** Nobody hears of a refusal faster than a packet goes there and back. A line that broke off had to begin first. */
const AT_ONCE = 1500;

export function endingOf(error: unknown, took: number): Ending {
  if (!(error instanceof Problem)) return "broken";
  if (error.code === "busy") return "busy";
  const { cause } = error;
  if (error.code !== "no_connection" || (cause instanceof Error && cause.name === "Error")) return "wrong";
  if (cause instanceof Error && cause.name === "TimeoutError") return "silent";
  return took < AT_ONCE ? "refused" : "broken";
}

/** When the Mac has last said something, and whether it ran on its battery then. */
export interface Heard {
  at: number;
  onBattery: boolean;
}

/** What a phone can know while it does not get through. What is missing is not known yet. */
export interface Signs {
  /** What the phone itself says. It is sure only when it is on no net at all. */
  isOnline: boolean;
  /** Whether somebody answers who has nothing to do with the Mac. */
  internet?: boolean;
  /** Whether Tailscale does, through which the way leads. */
  tailscale?: boolean;
  /** The way leads through the network at home, and through nobody else. */
  isNear?: boolean;
  mac?: Ending;
  heard?: Heard;
}

/** Until everybody has answered nobody knows. "away": the address is good for one network, and this device is most likely in another. */
export type Verdict = WayEnds | "looking" | "away";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** The step at which the way ends, from the phone to the Mac. */
export function verdictOf({ isOnline, internet, tailscale, isNear, mac, heard }: Signs, now: number): Verdict {
  // Whoever has got an answer needs nobody else to know that there is a net.
  if (mac === "busy") return "busy";
  if (mac === "answered") return "slow";
  if (mac === "wrong") return "stranger";
  // An app on the Home Screen may think that it has no net although it does (WebKit bug 227113), so whoever answers is believed.
  if (!isOnline && !internet && !tailscale) return "offline";
  if (isNear) {
    if (mac === undefined) return "looking";
    // Somebody who was at home a moment ago and is not heard on the battery has fallen asleep beside us.
    return heard?.onBattery && now - heard.at < HOUR ? "asleep" : "away";
  }
  if (internet === undefined || tailscale === undefined || mac === undefined) return "looking";
  if (!tailscale) return internet ? "no_tailscale" : "no_internet";
  // With the lid closed a Mac on its battery is asleep within a minute.
  if (heard?.onBattery && now - heard.at < DAY) return "asleep";
  return mac === "refused" ? "refused" : "silent";
}

const of = (answer: boolean | undefined): State => (answer === undefined ? "going" : answer ? "good" : "bad");

/** The same, step by step. One of them has failed at most: what lies behind it cannot be seen from here. */
export function stepsOf(signs: Signs, isTrying: boolean): Record<"net" | "tailscale" | "address" | "mac", State> {
  const { isOnline, internet, mac } = signs;
  if (mac === "answered" || mac === "busy") {
    return { net: "good", tailscale: "good", address: isTrying ? "going" : "good", mac: "good" };
  }
  if (mac === "wrong") {
    // Whoever has answered there may stand in front of all the others too.
    const seen = (answer: boolean | undefined) => (answer ? "good" : "unknown");
    return { net: seen(internet || signs.tailscale), tailscale: seen(signs.tailscale), address: isTrying ? "going" : "bad", mac: "unknown" };
  }
  const isOut = !isOnline && !internet && !signs.tailscale;
  if (signs.isNear) {
    const net = isOut ? "bad" : isOnline ? "good" : of(internet);
    const address = isTrying || mac === undefined ? "going" : net === "bad" ? "unknown" : "bad";
    return { net, tailscale: "unknown", address, mac: "unknown" };
  }
  const net = signs.tailscale ? "good" : isOut ? "bad" : of(internet);
  const tailscale = net === "bad" ? "unknown" : of(signs.tailscale);
  const address = isTrying || mac === undefined ? "going" : tailscale === "good" ? "bad" : "unknown";
  return { net, tailscale, address, mac: "unknown" };
}
