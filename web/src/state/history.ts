import { readEvents } from "@/api/calls";
import { change, data } from "./data";
import { undelivered } from "./outbox";
import { placeIn } from "./places";
import { type History, mergeEvents } from "./reduce";

const PAGE = 100;
/** For going back to a place far up: fewer and larger steps. */
export const LEAP = 500;

const fresh: History = { events: [], more: false, loaded: false, status: "loading" };

const turnedOf = (chatId: string) => data.get().chats.find(({ id }) => id === chatId)?.turned;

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
  // Whatever happens while the answer is on its way, it is about the chat as it was now, or later.
  put(chatId, (history) => ({ ...history, status: "loading", turned: turnedOf(chatId) }));
  try {
    const { events, more } = await readEvents(chatId, PAGE);
    change(({ history, outbox }) => ({
      history: {
        ...history,
        [chatId]: {
          ...(history[chatId] ?? fresh),
          events: mergeEvents(history[chatId]?.events ?? [], events),
          more,
          loaded: true,
          status: "idle",
        },
      },
      outbox: undelivered(outbox, events),
    }));
  } catch {
    put(chatId, (history) => ({ ...history, status: "failed" }));
  }
}

let readings = 0;
const latest = new Map<string, number>();

/** The chat is another one before its end. All that has been read stays on the screen until the new has come as a whole. */
export async function readAnew(chatId: string) {
  const mine = (readings += 1);
  latest.set(chatId, mine);
  const turned = turnedOf(chatId);
  const most = Math.min(LEAP, Math.max(PAGE, data.get().history[chatId]?.events.length ?? 0));
  try {
    const { events, more } = await readEvents(chatId, most);
    // Somebody has gone back once more meanwhile, and that is being read.
    if (latest.get(chatId) !== mine) return;
    change(({ history, outbox }) => {
      const last = events.at(-1)?.seq ?? 0;
      // What came before the answer and is not in it has been put aside since.
      const all = mergeEvents(events, (history[chatId]?.late ?? []).filter(({ seq }) => seq > last));
      return {
        history: { ...history, [chatId]: { events: all, more, loaded: true, status: "idle", turned } },
        outbox: undelivered(outbox, all),
      };
    });
  } catch {
    // It is tried again with the next connection, and until then what was there can still be read.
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

/** An open chat may hold so many events before it lets go of its beginning. */
const MOST = 5 * PAGE;

/**
 * A chat may stay open for days while agents write in it. Everything that has come since would stay drawn: a thousand answers are half a
 * gigabyte, and all of them are looked at with every new event. So for whoever is at its end the chat is again as it was when it was
 * opened: the last pages, and the rest comes back when somebody goes up to it. `needed`: the first event that must stay in any case,
 * because somebody still works at it or waits for an answer to it.
 */
export function leaveBeginning(chatId: string, needed = Number.POSITIVE_INFINITY) {
  const held = data.get().history[chatId];
  if (!held?.loaded || held.status !== "idle" || held.events.length <= MOST) return;
  const last = held.events.length - 2 * PAGE;
  // With a message at its beginning: an answer without its question would look like one that has lost it.
  const first = held.events.findLastIndex(({ seq, body }, place) => place <= last && seq <= needed && ["user", "relay"].includes(body.kind));
  if (first > 0) put(chatId, (history) => ({ ...history, events: history.events.slice(first), more: true }));
}
