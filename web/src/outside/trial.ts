import type { Trial } from "@/api/types";

/** What a try has shown, as far as it can be seen from the Mac. */
export type Finding = "good" | "busy" | "offline" | "no_relay" | "stranger" | "hidden" | "only_inner" | "only_outer" | "silent";

export function findingOf({ net, relay, outer, inner }: Trial): Finding {
  if (outer.took && inner.took) return "good";
  if (outer.why === "busy" || inner.why === "busy") return "busy";
  if (outer.took) return "only_outer";
  // Nobody comes in by way of the internet now, or this Mac cannot see it.
  if (!net) return "offline";
  if (!relay) return "no_relay";
  if (outer.why === "certificate") return "stranger";
  if (!inner.took) return "silent";
  return outer.why === "name" ? "hidden" : "only_inner";
}
