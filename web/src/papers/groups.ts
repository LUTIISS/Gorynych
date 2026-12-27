import type { PaperOfChat } from "@/api/types";

/** Whose a file of a chat is: the person has given it, agents have only read it, or they have made something of it. */
export const groups = ["given", "used", "made"] as const;
export type PaperGroup = (typeof groups)[number];

/** One that was given and then changed is in two of them: it is looked for in both. */
export const isIn = ({ how, given }: PaperOfChat, group: PaperGroup): boolean =>
  group === "given" ? how === "given" || given === true : group === "used" ? how === "used" : how === "made" || how === "changed";

/** The one that is asked for, and otherwise the first with something in it: what was made is looked for most. */
export function groupFor(papers: readonly PaperOfChat[], wanted: string | null): PaperGroup {
  const has = (group: PaperGroup) => papers.some((paper) => isIn(paper, group));
  return groups.find((group) => group === wanted) ?? (["made", "given", "used"] as const).find(has) ?? "made";
}
