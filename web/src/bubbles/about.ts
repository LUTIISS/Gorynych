import type { Reply } from "@/api/types";
import { text } from "@/text";

const words = text.bubbles;

/** "14 раз, обычно после коммита". Nothing for what a model has written. */
export function countOf({ times, sign }: Reply): string | undefined {
  if (times === undefined) return undefined;
  return [words.times(times), ...(sign ? [words.usually(words.signs[sign])] : [])].join(", ");
}

export const reasonOf = ({ by }: Reply) => (by === "said" ? words.often : by === "brought" ? words.brought : words.meant);

/** Why it stands there: "Ты часто так пишешь: 14 раз, обычно после коммита". */
export function aboutReply(reply: Reply): string {
  const count = countOf(reply);
  return count ? `${reasonOf(reply)}: ${count}` : reasonOf(reply);
}
