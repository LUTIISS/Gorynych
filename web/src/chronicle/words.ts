import type { Deed } from "@/api/types";
import { locale } from "@/lib/language";
import { providerNames, text } from "@/text";
import type { DeedId } from "./deeds";

const words = text.chronicle;

export interface Told {
  title: string;
  line: string;
  /** What is pressed into the back, a row after the other: when, what in two rows, what was said to it, and where. */
  when: string;
  fact: string[];
  word: string;
  /** Nothing when the chat is gone, or when it has not happened yet. */
  chat?: string;
}

/** What a deed says. Without one, how it will look when it has happened. */
export function tell(id: DeedId, deed?: Pick<Deed, "at" | "who">, chatName?: string): Told {
  const { title, line, fact, word } = words.deeds[id];
  const names = (deed?.who ?? []).map((one) => providerNames[one]);
  const say = (told: string | ((names: string[]) => string)) => (typeof told === "string" ? told : told(names));
  if (!deed) return { title, line: words.deeds[id].hint, when: words.toCome, fact: say(fact).split("\n"), word: words.toComeWord };
  const when = new Date(deed.at).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
  return { title, line: say(line), when: when.replace(/\s*г\.$/, ""), fact: say(fact).split("\n"), word: words.said(say(word)), chat: chatName && words.chat(chatName) };
}

/** A short word goes with the one after it: at the end of a row it would hang there alone. */
export const glued = (words: string) => words.replace(/(?<=^|[\s«“(])(\p{L}{1,2}) /gu, "$1\u00a0");

/** One side of it for those who listen. */
export function sideInWords({ title, line, when, fact, word, chat }: Told, side: 0 | 1): string {
  return side === 0 ? words.front(title, line) : words.back([`${when}.`, ...fact, word, chat].filter(Boolean).join(" "));
}
