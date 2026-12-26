import { useEffect, useRef, useState } from "react";
import { lookAtPaper } from "@/api/calls";
import { Problem } from "@/api/request";
import type { Sight, Why } from "@/api/types";
import { useWhileSeen } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { text } from "@/text";

export interface Seen {
  /** What is shown. It stays while a newer one is not ready yet. */
  sight?: Sight;
  /** Why nothing is. `no_connection` when the Mac could not be asked. */
  why?: Why | "no_connection";
  /** The file was written anew while it was open, and this is when. */
  renewedAt?: number;
}

/** Those that were open a moment ago are there at once. */
const known = new Map<string, Sight>();
const MOST = 60;

function remember(key: string, sight: Sight) {
  known.delete(key);
  known.set(key, sight);
  if (known.size > MOST) known.delete(known.keys().next().value!);
}

/** Somebody is about to look at it. Whatever is known by then is there at once. */
export async function prepare(chatId: string, path: string): Promise<Sight | undefined> {
  const key = `${chatId} ${path}`;
  if (!known.has(key)) {
    // Whoever really looks is told why it is not shown.
    const sight = await lookAtPaper(chatId, path).catch(() => undefined);
    if (sight && !known.has(key)) remember(key, sight);
  }
  return known.get(key);
}

/** On the Mac a look costs nothing, from outside each one goes through the net. */
const EVERY = onThisMac() ? 2500 : 5000;

/** An agent writes a file in pieces, and for a moment it is broken. What was seen before stays for so long. */
const HALF_WRITTEN = 12_000;

const isWhy = (code: string): code is Why => code in text.papers.why;

/** What is known of a file, for as long as it is open: when an agent writes it anew, it is seen anew. */
export function useSight(chatId: string, path: string): Seen {
  const key = `${chatId} ${path}`;
  const [seen, setSeen] = useState<Seen>(() => ({ sight: known.get(key) }));
  const latest = useRef(seen);
  const brokenSince = useRef<number>(undefined);
  const asking = useRef<AbortController>(undefined);
  /** Whether the Mac has answered since the file was opened. What is known from before may be old, and that is no news. */
  const hasLooked = useRef(false);

  const put = (next: Seen) => {
    latest.current = next;
    setSeen(next);
  };

  const look = async () => {
    // The last question may still be on its way: a page of a phone that has just woken up asks twice.
    asking.current?.abort();
    const asked = new AbortController();
    asking.current = asked;
    try {
      const sight = await lookAtPaper(chatId, path, asked.signal);
      if (asked.signal.aborted) return;
      const { sight: before, renewedAt } = latest.current;
      const isNews = before !== undefined && hasLooked.current;
      hasLooked.current = true;
      if (sight.version === before?.version && sight.but === before.but) {
        if (latest.current.why) put({ sight, renewedAt });
        return;
      }
      if (before && !before.but && (sight.but === "broken" || sight.but === "too_long")) {
        brokenSince.current ??= Date.now();
        if (Date.now() - brokenSince.current < HALF_WRITTEN) return;
      }
      brokenSince.current = undefined;
      remember(key, sight);
      put({ sight, renewedAt: isNews ? Date.now() : renewedAt });
    } catch (error) {
      if (asked.signal.aborted) return;
      const code = error instanceof Problem ? error.code : "";
      if (isWhy(code)) {
        known.delete(key);
        put({ why: code });
      } else if (!latest.current.sight) put({ why: "no_connection" });
    }
  };

  useWhileSeen(() => void look(), EVERY, key);
  useEffect(() => () => asking.current?.abort(), []);
  return seen;
}
