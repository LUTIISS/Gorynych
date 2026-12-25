import { readEvents } from "@/api/calls";
import { change, data } from "./data";
import { undelivered } from "./outbox";
import { placeIn } from "./places";
import { type History, mergeEvents } from "./reduce";

const PAGE = 100;
/** For going back to a place far up: fewer and larger steps. */
export const LEAP = 500;

const fresh: History = { events: [], more: false, loaded: false, status: "loading" };

function put(chatId: string, update: (held: History) => History) {
  change(({ history }) => ({ history: { ...history, [chatId]: update(history[chatId] ?? fresh) } }));
}

/**
 * Reads the end of a chat. From the moment of the request the stream adds what is new, and a page that comes later
 * is merged with it, so nothing is lost in between.
 */
export async function openHistory(chatId: string) {
  const held = data.get().history[chatId];
  if (held?.loaded || held?.status === "loading") return;
  put(chatId, (history) => ({ ...history, status: "loading" }));
  try {
    const { events, more } = await readEvents(chatId, PAGE);
    change(({ history, outbox }) => ({
      history: {
        ...history,
        [chatId]: { events: mergeEvents(history[chatId]?.events ?? [], events), more, loaded: true, status: "idle" },
      },
      outbox: undelivered(outbox, events),
    }));
  } catch {
    put(chatId, (history) => ({ ...history, status: "failed" }));
  }
}

export async function loadOlder(chatId: string, limit = PAGE) {
  const held = data.get().history[chatId];
  const oldest = held?.events[0];
  if (!held?.loaded || !held.more || held.status === "loading" || !oldest) return;
  put(chatId, (history) => ({ ...history, status: "loading" }));
  try {
    const { events, more } = await readEvents(chatId, limit, oldest.seq);
    put(chatId, (history) => ({ ...history, events: mergeEvents(history.events, events), more, status: "idle" }));
  } catch {
    put(chatId, (history) => ({ ...history, status: "failed" }));
  }
}

/**
 * A chat that is not on the screen keeps only its end, so the next opening is quick. Whoever was reading above comes back to that
 * place, and then everything from there on is kept, with a page before it.
 */
export function leaveHistory(chatId: string) {
  const held = data.get().history[chatId];
  if (!held?.loaded) return;
  const place = placeIn(chatId);
  const at = place ? held.events.findIndex(({ seq }) => seq >= place.seq) : -1;
  const first = (at === -1 ? held.events.length : at) - PAGE;
  if (first > 0) put(chatId, (history) => ({ ...history, events: history.events.slice(first), more: true }));
}
