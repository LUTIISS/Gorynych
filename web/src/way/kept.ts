import type { Diary } from "@/api/types";
import type { Heard } from "./signs";

// Beside the page itself and the wish of a notice (public/sw.js). It lies on this phone, and only the Mac is ever told of it.
const STORE = "gorynych-way";
const NAME = "/way";

/** What this phone remembers of its way to the Mac, also after it was put away or its page was closed. */
export interface Kept {
  heard?: Heard;
  /** When it did not get through, the oldest first, until the Mac has been told. */
  misses: Diary["misses"];
}

export async function readKept(): Promise<Kept> {
  try {
    const kept = await caches.match(NAME, { cacheName: STORE });
    return kept ? ((await kept.json()) as Kept) : { misses: [] };
  } catch {
    // Without it the page knows only what it has seen since it was opened.
    return { misses: [] };
  }
}

export async function keep(kept: Kept) {
  try {
    await (await caches.open(STORE)).put(NAME, new Response(JSON.stringify(kept)));
  } catch {
    // A phone without room for a few letters.
  }
}
