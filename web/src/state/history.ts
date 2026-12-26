import { readEvents } from "@/api/calls";
import { change, data } from "./data";
import { undelivered } from "./outbox";
import { placeIn } from "./places";
import { type Far, type History, KEPT, mergeEvents, MOST_HELD } from "./reduce";

const PAGE = 100;
/** As much as the Mac gives at once. */
const LEAP = 500;
/** So much is read around a place far up, one half before it and one after. */
const AROUND = 300;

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
  const { events: held, far } = data.get().history[chatId] ?? fresh;
  const most = Math.min(LEAP, Math.max(PAGE, held.length));
  // Whoever looks at something far up stays there, and what stands below it may be another chat now.
  const top = far?.events[0]?.seq;
  const again = top === undefined ? undefined : readEvents(chatId, Math.min(LEAP, Math.max(PAGE, far!.events.length)), ["after", top - 1]);
  try {
    const [{ events, more }, passage] = await Promise.all([readEvents(chatId, most), again]);
    // Somebody has gone back once more meanwhile, and that is being read.
    if (latest.get(chatId) !== mine) return;
    change(({ history, outbox }) => {
      const last = events.at(-1)?.seq ?? 0;
      // What came before the answer and is not in it has been put aside since.
      const all = mergeEvents(events, (history[chatId]?.late ?? []).filter(({ seq }) => seq > last));
      const anew: History = { events: all, more, loaded: true, status: "idle", turned };
      const isThere = passage && passage.events.length > 0 && history[chatId]?.far === far;
      return {
        history: { ...history, [chatId]: isThere ? withFar(anew, { ...far!, events: passage.events, status: "idle" }) : anew },
        outbox: undelivered(outbox, all),
      };
    });
  } catch {
    // It is tried again with the next connection, and until then what was there can still be read.
  }
}

/** Of what is looked at: of the passage far up, when there is one, and otherwise of the run at the end. */
export async function loadOlder(chatId: string, limit = PAGE) {
  const held = data.get().history[chatId];
  if (held?.far) return loadBefore(chatId, held.far);
  const oldest = held?.events[0];
  if (!held?.loaded || !held.more || held.status === "loading" || !oldest) return;
  put(chatId, (history) => ({ ...history, status: "loading" }));
  try {
    const { events, more } = await readEvents(chatId, limit, ["before", oldest.seq]);
    put(chatId, (history) => ({ ...history, events: mergeEvents(history.events, events), more, status: "idle" }));
  } catch {
    put(chatId, (history) => ({ ...history, status: "failed" }));
  }
}

/**
 * Whether the page has what stands at this place of a chat, or knows that nothing does. Everything around an event is there, so when it is
 * not, it has gone.
 */
export function reaches({ events, more, far }: History, seq: number): boolean {
  const [oldest] = events;
  if (!more || !oldest || oldest.seq <= seq) return true;
  const [top, last] = [far?.events[0], far?.events.at(-1)];
  return top !== undefined && (top.seq <= seq || !far!.more) && seq <= last!.seq;
}

/** A passage that reaches down to the run is a part of it, and nothing is missing between them any more. */
function withFar(history: History, far: Far): History {
  const [oldest] = history.events;
  const last = far.events.at(-1);
  if (oldest && last && last.seq < oldest.seq) return { ...history, far };
  return { ...history, events: mergeEvents(history.events, far.events), more: far.more, far: undefined };
}

/** Chats on a Mac whose Gorynych is older than this one: asked for the middle of a chat, it gives the end. */
const stepwise = new Set<string>();

/**
 * Goes to a place that is further up than what has been loaded. In one request, however long the chat is: all there is between it and the
 * end would be dozens of them, one after another.
 */
export async function goFar(chatId: string, seq: number) {
  if (stepwise.has(chatId)) return loadOlder(chatId, LEAP);
  await readFar(chatId, { around: seq, events: [], more: true, status: "idle" }, async (far) => {
    const { events, more, later } = await readEvents(chatId, AROUND, ["around", seq]);
    if (later === undefined) stepwise.add(chatId);
    return later === undefined ? undefined : { ...far, events, more };
  });
}

const loadBefore = (chatId: string, far: Far) =>
  far.more && far.events[0]
    ? readFar(chatId, far, async () => {
        const { events, more } = await readEvents(chatId, PAGE, ["before", far.events[0]!.seq]);
        return { ...far, events: [...events, ...far.events], more };
      })
    : undefined;

/** One reads on from a passage far up, and comes to the end of the chat in the end. */
export async function loadLater(chatId: string) {
  const far = data.get().history[chatId]?.far;
  const last = far?.events.at(-1);
  if (!last) return;
  await readFar(chatId, far!, async () => {
    const { events } = await readEvents(chatId, PAGE, ["after", last.seq]);
    // There is the end of the chat at least. Without it one would be asked for again and again.
    if (events.length === 0) throw new Error("nothing comes after this passage");
    return { ...far!, events: [...far!.events, ...events] };
  });
}

/** `read` gives the passage as it is then. When the answer comes, nobody may be looking at it any more, or at another one. */
async function readFar(chatId: string, far: Far, read: (far: Far) => Promise<Far | undefined>) {
  if (far.status === "loading") return;
  const going: Far = { ...far, status: "loading" };
  put(chatId, (history) => ({ ...history, far: going }));
  const settle = (update: (held: History) => History) => {
    if (data.get().history[chatId]?.far === going) put(chatId, update);
  };
  try {
    const next = await read(far);
    settle((history) => (next ? withFar(history, { ...next, status: "idle" }) : { ...history, far: undefined }));
  } catch {
    settle((history) => ({ ...history, far: { ...far, status: "failed" } }));
  }
}

/** Back to the end of the chat. */
export function leaveFar(chatId: string) {
  if (data.get().history[chatId]?.far) put(chatId, (history) => ({ ...history, far: undefined }));
}

/**
 * A chat that is not on the screen keeps only its end, so the next opening is quick. Whoever was reading above comes back to that
 * place, and then everything from there on is kept, with a page before it.
 */
export function leaveHistory(chatId: string) {
  leaveFar(chatId);
  const held = data.get().history[chatId];
  if (!held) return;
  put(chatId, (history) => ({ ...history, left: true }));
  if (!held.loaded) return;
  const place = placeIn(chatId);
  // Further up than the run goes, or below it: then nothing of it is needed for the way back.
  const isIn = place !== undefined && held.events[0] !== undefined && held.events[0].seq <= place.seq;
  const at = isIn ? held.events.findIndex(({ seq }) => seq >= place.seq) : -1;
  const first = (at === -1 ? held.events.length : at) - PAGE;
  if (first > 0) put(chatId, (history) => ({ ...history, events: history.events.slice(first), more: true }));
}

/** Somebody opens a chat: what is held of it is there at once, and nothing of it goes any more while they look. */
export function comeTo(chatId: string) {
  if (data.get().history[chatId]?.left) put(chatId, (history) => ({ ...history, left: undefined }));
}

/**
 * A chat may stay open for days while agents write in it. Everything that has come since would stay drawn: a thousand answers are half a
 * gigabyte, and all of them are looked at with every new event. So for whoever is at its end the chat is again as it was when it was
 * opened: the last pages, and the rest comes back when somebody goes up to it. `needed`: the first event that must stay in any case,
 * because somebody still works at it or waits for an answer to it.
 */
export function leaveBeginning(chatId: string, needed = Number.POSITIVE_INFINITY) {
  const held = data.get().history[chatId];
  if (!held?.loaded || held.status !== "idle" || held.events.length <= MOST_HELD) return;
  const last = held.events.length - KEPT;
  // With a message at its beginning: an answer without its question would look like one that has lost it.
  const first = held.events.findLastIndex(({ seq, body }, place) => place <= last && seq <= needed && ["user", "relay"].includes(body.kind));
  if (first > 0) put(chatId, (history) => ({ ...history, events: history.events.slice(first), more: true }));
}
