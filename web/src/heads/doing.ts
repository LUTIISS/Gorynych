import type { Live, Member } from "@/api/types";
import type { Posture } from "./postures";

/** What somebody at work does, as far as one can see it from outside. */
export type Doing = "waits" | "writes" | "works" | "checks" | "thinks";

export function doingOf(member: Member, live: Live | undefined, isChecker: boolean): Doing {
  if (member.state === "waiting") return "waits";
  if (live?.text) return "writes";
  if (live?.tool) return "works";
  return isChecker ? "checks" : "thinks";
}

export const postureOf: Record<Doing, Posture> = {
  waits: "straight",
  writes: "bowed",
  works: "bowed",
  checks: "narrow",
  thinks: "up",
};

/** So many have room beside each other. */
export const MOST = 3;

/** Whose heads are shown when there are more than have room: one of each program first, so that nobody is taken for another. */
export function shownOf<T extends Pick<Member, "provider">>(members: T[]): T[] {
  const first = members.filter(({ provider }, place) => members.findIndex((one) => one.provider === provider) === place);
  return [...first, ...members.filter((member) => !first.includes(member))].slice(0, MOST);
}
