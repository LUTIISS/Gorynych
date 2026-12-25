import { expect, it } from "vitest";
import type { Door, Trial } from "@/api/types";
import { findingOf } from "./trial";

const open: Door = { took: 600 };
const not = (why: Door["why"]): Door => ({ why });
const well: Trial = { net: true, relay: "Frankfurt", outer: open, inner: open };

it.each<[string, Partial<Trial>, ReturnType<typeof findingOf>]>([
  ["both doors open", {}, "good"],
  ["both open although nobody else answers", { net: false }, "good"],
  ["the service is stuck behind one of them", { outer: not("busy") }, "busy"],
  ["the service is stuck behind the other", { outer: not("silence"), inner: not("busy") }, "busy"],
  ["nobody answers this Mac", { net: false, relay: undefined, outer: not("name") }, "offline"],
  ["it has no relay", { relay: undefined, outer: not("silence") }, "no_relay"],
  ["a page to sign in stands in between", { outer: not("certificate") }, "stranger"],
  ["the VPN does not know the name", { outer: not("name") }, "hidden"],
  ["the internet does not lead there", { outer: not("silence") }, "only_inner"],
  ["a phone with the app of Tailscale is refused, as before 0.11.0", { inner: not("refused") }, "only_outer"],
  ["nothing leads there", { outer: not("silence"), inner: not("silence") }, "silent"],
  ["nothing leads there, and the name is not known either", { outer: not("name"), inner: not("refused") }, "silent"],
])("%s", (_, change, finding) => {
  expect(findingOf({ ...well, ...change })).toBe(finding);
});
