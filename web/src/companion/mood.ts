import type { Account, Chat, ChatEvent } from "@/api/types";
import { spentWindow } from "@/heads/fire";
import { waiting, working } from "@/lib/chats";
import { oneOf } from "@/state/settings";

export const companions = ["gorynych", "ilya", "svyatoslav", "hut", "frog", "cat", "wolf", "bear", "bun", "fish", "emelya", "sack", "koschei", "yaga", "firebird", "frost", "maiden"] as const;
export type Companion = (typeof companions)[number];

/** Nobody is there until somebody is chosen. */
export const readCompanion = oneOf<Companion | "none">([...companions, "none"], "none");

/** What he does as long as things are as they are. */
export type Mood = "needed" | "works" | "sits" | "spent" | "sleeps" | "rests";

/** From when to when he sleeps by his fire, in hours of this Mac. */
const NIGHT = { from: 23, to: 6 };

interface Around {
  chat: Chat;
  accounts: Account[];
  /** The person is writing right now. */
  isTyping: boolean;
  now: number;
}

/** What must not be missed comes first, and nothing of it is made up: he shows what is so. */
export function moodOf({ chat, accounts, isTyping, now }: Around): Mood {
  if (waiting(chat).length > 0) return "needed";
  if (isTyping) return "sits";
  if (working(chat).length > 0) return "works";
  const own = chat.members.flatMap(({ accountId }) => accounts.find(({ id }) => id === accountId) ?? []);
  if (own.some((account) => spentWindow(account, now))) return "spent";
  const hour = new Date(now).getHours();
  return hour >= NIGHT.from || hour < NIGHT.to ? "sleeps" : "rests";
}

/** Work that has taken so long was hard, in milliseconds. */
export const HARD = 3 * 60_000;

/**
 * Whether what has just ended is worth a salute: it went well, and it has taken its time or somebody else has checked it. A
 * salute for everything would soon be one for nothing. Whoever waits for the person has not ended: `outcome` is still that of the
 * answer before.
 */
export function wasHard(chat: Chat, lasted: number, last: ChatEvent[]): boolean {
  if (chat.outcome !== "done" || waiting(chat).length > 0) return false;
  return lasted >= HARD || last.some(({ body }) => body.kind === "relay" && body.what === "check");
}
