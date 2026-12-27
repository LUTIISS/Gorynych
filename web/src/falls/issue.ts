import type { Fall } from "@/api/types";

const HOME = "https://github.com/LUTIISS/Gorynych/issues/new";
/** GitHub takes no longer address than about eight thousand signs. */
const LONGEST = 5_000;

/** A new issue that is written already but for the report, which waits in the clipboard. For strangers, so in English and without a word of a chat. */
export function issueAbout({ version, kind, trace = "" }: Fall): string {
  const why = { endless: "it went round in circles", memory: "macOS needed the memory", mistake: "a mistake in the code", unknown: "nobody knows why" }[kind];
  const body = ["What were you doing when it happened?", "", "", "The report (paste it here, it is in your clipboard):", "", "```", trace.split("\n").slice(0, 14).join("\n"), "```"].join("\n");
  const address = `${HOME}?${new URLSearchParams({ title: `${version} fell: ${why}`, body })}`;
  return address.length > LONGEST ? `${HOME}?${new URLSearchParams({ title: `${version} fell: ${why}` })}` : address;
}
