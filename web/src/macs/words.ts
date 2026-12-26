import type { OtherMac } from "@/api/types";
import { saidTime } from "@/copies/when";
import { text } from "@/text";

/** How things are between this Mac and that one, in a few words. */
export function howWords({ state, since }: Pick<OtherMac, "state" | "since">, now: number): string {
  const words = text.macs.states;
  return state === "away" && since ? words.awaySince(saidTime(since, now)) : words[state];
}
