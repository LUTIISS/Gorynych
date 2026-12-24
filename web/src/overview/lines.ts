import { withoutSigns } from "@/lib/words";

/** A sign that a list was written with, when it is pasted from somewhere else: "- ", "2. ", "[ ] ". */
const SIGN = /^\s*(?:[-*•]|\d{1,2}[.)])?\s*(?:\[[ xX]?\])?\s+(?=\S)/;

/** One line for every line that was typed or pasted. */
export function linesOf(words: string): string[] {
  const lines = words.split("\n").map((line) => ` ${line}`.replace(SIGN, "").trim());
  return lines.filter(Boolean);
}

/** The same words without a break in them. */
export const asOneLine = (words: string) => words.split(/\s+/).filter(Boolean).join(" ");

/** As it is shown: the model writes names in backticks, and in a line of plain words they only stand in the way. */
export const shownLine = (words: string) => withoutSigns(words, []).text;

/** Words that are put into a field for a message: under what has been typed there. */
export const added = (before: string, words: string) => (before.trim() === "" ? words : `${before.trimEnd()}\n${words}`);
