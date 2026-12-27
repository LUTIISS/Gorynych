import { keepBegun, say } from "@/api/calls";
import { isRefusal, Problem, problemText } from "@/api/request";
import type { Attachment, Begun, FilesWish } from "@/api/types";
import { allThere, forgetOnMac, way } from "@/files/files";
import { NOTHING } from "@/files/way";
import { newKey } from "@/lib/key";
import { newestIn } from "@/macs/everywhere";
import { text as words } from "@/text";
import { onTheWayToLine } from "@/waiting/waiting";
import { boundsSettled } from "./bounds";
import { change, data, putChat } from "./data";
import { keeper } from "./drafts";
import { beforeLeaving, holdsBack, takesAlong } from "./luggage";
import { mindsSettled } from "./minds";
import { modesSettled } from "./modes";
import type { Outgoing } from "./outbox";
import { session } from "./session";

/** Later than this nobody expects any more that a message still goes by itself. */
const SOON = 10 * 60_000;
/** Between two tries, when the Mac is there and only the message did not get through. */
const PAUSES = [2000, 4000, 8000, 15_000];

interface SendOptions {
  /** The place whose files go along, also those that are still on their way to the Mac. */
  filesOf?: string;
  /** A quick reply, as it stood there. The Mac learns nothing from it about how the person talks. */
  offered?: boolean;
  /** Whoever is at work reads it in the middle of the answer. */
  now?: boolean;
  /** What it was in the field until now (`keeper.take`). */
  begun?: string;
  /** The message whose place it takes. */
  instead?: number;
  /** The version of the chat that is on the screen, when it is not the one that counts. */
  way?: string;
  /** Files that go back before anybody hears it. */
  returns?: FilesWish;
  /**
   * Somebody has changed one of those files since the list was read, and nothing was done. The message goes back to where it was
   * written, with a new list beside it. `false`: something else is written there by now.
   */
  onOutdated?(message: Outgoing, problem: string): boolean;
}

const wayBack = new Map<string, NonNullable<SendOptions["onOutdated"]>>();

export function sendMessage(
  chatId: string,
  text: string,
  to: string[],
  { filesOf, offered, now, begun, instead, way: version, returns, onOutdated }: SendOptions = {},
) {
  const key = newKey();
  if (returns && onOutdated) wayBack.set(key, onOutdated);
  if (filesOf !== undefined) way.hand(filesOf, key);
  // Whoever sends a message with something missing wants it to be tried again.
  way.again(key);
  const files = filesThere(key);
  const message: Outgoing = {
    key,
    chatId,
    text,
    to,
    // Of what is not so nothing has to be said.
    offered: offered || undefined,
    now: now || undefined,
    begun,
    instead,
    way: version,
    returns,
    files,
    status: turnOf(chatId, files),
    after: newestIn(data.get(), chatId) ?? 0,
  };
  change(({ outbox }) => ({ outbox: [...outbox, message] }));
  return send(message);
}

/** Those that were given up together go together, in the order in which they were written, whichever of them the press was on. */
export async function sendAgain(message: Outgoing) {
  const { outbox } = data.get();
  const all = message.isLate ? outbox.filter((one) => one.chatId === message.chatId && one.isLate) : [message];
  // Whoever sends it may have changed something in it before (src/slate/go-on.tsx).
  await Promise.all(all.map((one) => sendOneAgain(one.key === message.key ? message : one)));
}

function sendOneAgain({ key, chatId, files, ...rest }: Outgoing) {
  // What has arrived before is not sent again.
  way.again(key);
  const status = turnOf(chatId, files, key);
  const message: Outgoing = { ...rest, key, chatId, files, status, problem: undefined, isLate: undefined };
  update(key, message);
  return send(message);
}

/** The person does not want it any more. */
export function discard(key: string) {
  const { files = [], kept, begun } = find(key) ?? {};
  isDone(key);
  callOff(key);
  for (const { id } of files) forgetOnMac(id);
  if (kept) keeper.end(key);
  if (begun) keeper.end(begun);
}

function callOff(key: string) {
  putAway(key);
  for (const chosen of heldBy(key)) way.takeBack(key, chosen.key);
  // Whatever was to follow it does not wait any longer.
  lookAnew();
}

/** The line was gone for too long, and the message does not go by itself any more. */
type IsLate = boolean;

/** Every message on its way, until it is told how it went. */
const going = new Map<string, Promise<IsLate>>();

/** Everything of theirs is there, and they only wait for the answer to the one before them. */
const inTurn = new Set<string>();

function send(message: Outgoing) {
  const { key, chatId } = message;
  const before = underWayBefore(chatId, key).map((earlier) => going.get(earlier.key));
  const told = deliver(message, before).finally(() => {
    going.delete(key);
    inTurn.delete(key);
  });
  going.set(key, told);
  return told;
}

/** One that was given up takes those along that have waited for it: they would arrive without it, or begin to wait anew. */
async function deliver(message: Outgoing, before: (Promise<IsLate> | undefined)[]): Promise<IsLate> {
  const { key, to, files, status } = message;
  const sentAt = Date.now();
  let turn = 0;
  const giveUp = () => {
    if (find(key)) fail(key, words.composer.tooLate, true);
    return "late" as const;
  };
  /** The Mac could not be reached. "back": there is still something to send when it is. */
  const waitForLine = async (): Promise<"back" | "gone" | "late"> => {
    // Put away meanwhile.
    if (!find(key)) return "gone";
    update(key, { status: "away" });
    // Whoever has only waited for the answer waits for longer now, and the chat says so.
    for (const later of data.get().outbox) if (inTurn.has(later.key) && later.chatId === message.chatId) update(later.key, { status: "waiting" });
    await lineIsBack(PAUSES[Math.min(turn, PAUSES.length - 1)]!);
    turn += 1;
    // One that is not there any more has nobody before it, and must not wait for those that wait for it.
    if (!find(key)) return "gone";
    // They were all cut off together, and go one after another again.
    const late = await Promise.all(underWayBefore(message.chatId, key).map((earlier) => going.get(earlier.key)));
    if (!find(key)) return "gone";
    return late.includes(true) || Date.now() - sentAt > SOON ? giveUp() : "back";
  };

  let there = files;
  if (status === "waiting") {
    for (;;) {
      const chosen = await way.settled(key);
      there ??= allThere(chosen);
      if (there) break;
      const failed = chosen.filter(({ state }) => state === "failed");
      const refused = failed.find(({ isCutOff }) => !isCutOff);
      if (refused || failed.length === 0) {
        if (find(key)) fail(key, refused?.problem);
        return false;
      }
      const line = await waitForLine();
      if (line !== "back") return line === "late";
      update(key, { status: "waiting" });
      way.again(key);
    }
    update(key, { files: there });
    way.letGo(key);
  }
  // Nobody is overtaken by what was written later: not whoever waits for files, and not whoever is on the way. When the line breaks just then
  // the second one would arrive, and the first one be tried again behind it. On this Mac an answer takes no time that one could see.
  if (before.length > 0) {
    inTurn.add(key);
    const late = await Promise.all(before);
    inTurn.delete(key);
    if (late.includes(true)) {
      giveUp();
      return true;
    }
  }
  const own = find(key);
  if (!own) return false;
  if (own.status !== "sending") update(key, { status: "sending" });
  for (;;) {
    // What was chosen a moment ago has to be there before the message is.
    const heldBack = await whatHoldsBack(to);
    if (heldBack) {
      fail(key, heldBack);
      return false;
    }
    try {
      await tell(message, there);
      return false;
    } catch (error) {
      if (message.returns && isSaidTo(error, "changed")) {
        hasOldList(message, problemText(error));
        return false;
      }
      if (isRefusal(error)) {
        fail(key, problemText(error));
        return false;
      }
    }
    const line = await waitForLine();
    if (line !== "back") return line === "late";
    update(key, { status: "sending" });
  }
}

async function whatHoldsBack(to: string[]): Promise<string | undefined> {
  if (!(await modesSettled(to))) return words.mode.heldBack;
  if (!(await mindsSettled(to))) return words.mind.heldBack;
  return (await boundsSettled()) ? undefined : words.bounds.heldBack;
}

/** The page that has shown the list may be gone. Then nobody can look at a new one, and only the words are left to be sent. */
function hasOldList({ key }: Outgoing, problem: string) {
  const message = find(key);
  if (!message) return;
  if (!wayBack.get(key)?.(message, problem)) {
    update(key, { returns: undefined });
    return fail(key, words.before.onlyWords);
  }
  isDone(key);
  putAway(key);
  if (message.kept) keeper.end(key);
  if (message.begun) keeper.end(message.begun);
}

/** Told to the Mac, and not answered yet. */
const unanswered = new Set<AbortController>();

async function tell({ key, chatId, text, to, offered, now, begun, instead, way: version, returns }: Outgoing, files: Attachment[] = []) {
  const beside = files.length > 0 ? files.map(({ id }) => id) : undefined;
  const asked = new AbortController();
  unanswered.add(asked);
  const message = { key, text, files: beside, to, offered, now, begun, instead, way: version, returns };
  const said = await say(chatId, message, asked.signal).finally(() => unanswered.delete(asked));
  isDone(key);
  if (said.waits !== undefined) {
    putChat(said.chat);
    // It may have left the line already, when this is the answer to a second try.
    return putAway(key);
  }
  const { seq } = said;
  // The stream may have been faster than this answer.
  const arrived = data.get().history[chatId]?.events.some((event) => event.seq === seq);
  if (arrived) putAway(key);
  else update(key, { status: "sent", seq });
}

const lookers = new Set<() => void>();

function lookAnew() {
  for (const look of [...lookers]) look();
}

/** Until the Mac tells how everything is, which it does first after every break. */
function lineIsBack(pause: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearInterval(timer);
      lookers.delete(done);
      resolve();
    };
    // The stream goes on, so only this one request was lost.
    const timer = setInterval(() => !session.get().lost && done(), pause);
    lookers.add(done);
  });
}

/** It stays where it has stood. Otherwise it would jump each time somebody begins or ends. */
function fail(key: string, problem?: string, isLate?: boolean) {
  const { chats, outbox } = data.get();
  const chat = chats.find(({ id }) => id === find(key)?.chatId);
  const own = outbox.filter(({ chatId }) => chatId === chat?.id);
  const inLine = chat !== undefined && onTheWayToLine(chat, own).some((message) => message.key === key);
  update(key, { status: "failed", problem, inLine, isLate });
  void leaveOnMac(key);
}

const find = (key: string) => data.get().outbox.find((message) => message.key === key);

const heldBy = (key: string) => (way.held.get()[key] ?? NOTHING).files;

function filesThere(key: string): Attachment[] | undefined {
  const there = allThere(heldBy(key));
  if (there) way.letGo(key);
  return there;
}

/** Those of a chat that are on their way and were written earlier than this one, or than whatever comes next. */
function underWayBefore(chatId: string, key?: string): Outgoing[] {
  const { outbox } = data.get();
  const end = outbox.findIndex((message) => message.key === key);
  return outbox.slice(0, end === -1 ? undefined : end).filter((one) => one.chatId === chatId && isUnderWay(one));
}

const isUnderWay = ({ status }: Outgoing) => status === "waiting" || status === "sending" || status === "away";

/** And of these the ones that may still take a while. */
const waitingBefore = (chatId: string, key?: string) => underWayBefore(chatId, key).filter(({ status }) => status !== "sending");

/** It goes at once, or waits for its own files and for those before it. */
const turnOf = (chatId: string, files: Attachment[] | undefined, key?: string) =>
  files && waitingBefore(chatId, key).length === 0 ? "sending" : "waiting";

const putAway = (key: string) => change(({ outbox }) => ({ outbox: outbox.filter((message) => message.key !== key) }));

// What has not reached the Mac when the page goes away

/** Said or put away by this page. The Mac may speak of them for another moment. */
const over = new Set<string>();

function isDone(key: string) {
  over.add(key);
  wayBack.delete(key);
}

/** What the Mac keeps of it, with the place in the chat where it is said. */
function unsent({ chatId, text, to, now, problem, instead, way: version, returns }: Outgoing, files: Attachment[], missing?: string[]) {
  const choice = { kind: "unsent", to, now, missing, problem, instead, way: version, returns } as const;
  return { chatId, words: text, files: files.map(({ id }) => id), choice, version: keeper.version() };
}

/** For the next page in this place, and for every other device: there it waits until somebody sends it or puts it away. */
async function leaveOnMac(key: string, farewell = false) {
  const message = find(key);
  if (!message) return;
  const { begun } = message;
  const { files, missing } = filesOf(message);
  try {
    await keepBegun(key, unsent(message, files, missing), farewell);
    update(key, { kept: true });
    if (begun) keeper.end(begun);
  } catch (error) {
    // It has arrived after all, and only the answer was lost.
    if (isSaidTo(error, "over")) putAway(key);
    else if (isSaidTo(error, "elsewhere")) update(key, { kept: true });
  }
}

const isSaidTo = (error: unknown, code: "over" | "elsewhere" | "changed") => error instanceof Problem && error.code === code;

/** Those that are on the Mac, and the names of all others. */
function filesOf({ key, files }: Outgoing): { files: Attachment[]; missing?: string[] } {
  if (files) return { files };
  const missing = heldBy(key).filter(({ state }) => state !== "there").map(({ name }) => name);
  return { files: heldBy(key).flatMap(({ state, there }) => (state === "there" && there ? [there] : [])), missing };
}

/** It never goes by itself any more: nobody knows how long ago it was written. */
function waitForPerson({ id: key, chatId, words: text, files = [], choice, device }: Begun) {
  if (choice?.kind !== "unsent" || chatId === undefined) return;
  const { to, now, missing = [], problem: why, instead, way: version, returns } = choice;
  const problem = [why ?? words.composer.leftOn(device), ...(missing.length > 0 ? [words.composer.without(missing)] : [])].join(" ");
  const message: Outgoing = {
    key,
    chatId,
    text,
    to: [...to],
    now,
    instead,
    way: version,
    returns,
    files,
    status: "failed",
    problem,
    kept: true,
    after: newestIn(data.get(), chatId) ?? 0,
  };
  change(({ outbox }) => ({ outbox: [...outbox, message] }));
}

let heard: readonly Begun[] = [];
let asOf = data.get().digestsAsOf;
let others = data.get().macs;

data.subscribe(() => {
  const { ready, begun, outbox, digestsAsOf, macs } = data.get();
  // The first word after every break is how everything is.
  if (digestsAsOf !== asOf) {
    asOf = digestsAsOf;
    // What was asked over the line before this one may never be answered, and hangs for half a minute. The same key does nothing twice.
    for (const asked of unanswered) asked.abort();
    lookAnew();
    for (const { key, status, kept } of outbox) if (status === "failed" && !kept) void leaveOnMac(key);
  }
  // Another Mac is back, maybe, and something waits for it.
  if (macs !== others) {
    others = macs;
    lookAnew();
  }
  if (!ready || begun === heard) return;
  const gone = heard.filter(({ id }) => !begun.some((one) => one.id === id));
  heard = begun;
  // Somebody has sent it or put it away on another device, maybe while its files were still on their way from here.
  for (const { id } of gone) if (find(id)?.kept && find(id)?.status !== "sent") callOff(id);
  for (const one of begun) if (!over.has(one.id) && !find(one.id)) waitForPerson(one);
});

const isOnlyHere = (message: Outgoing) => message.status !== "sent" && !message.kept;

/** What the page before this one has packed. The Mac knows best which of them have arrived after all. */
const left = takesAlong("outbox", () => {
  const all = data.get().outbox.filter(isOnlyHere);
  return all.map((message) => ({ ...message, ...filesOf(message) }));
});
if (left) void goOnWith(left);

async function goOnWith(all: (Outgoing & { missing?: string[] })[]) {
  for (const { missing, ...message } of all) {
    const { key, files = [], begun, problem: why } = message;
    try {
      await keepBegun(key, unsent(message, files, missing));
      if (begun) keeper.end(begun);
    } catch (error) {
      // It has arrived after all, or the last word of that page has, and then the Mac tells of it by itself.
      if (isSaidTo(error, "over") || isSaidTo(error, "elsewhere")) continue;
      const problem = [why ?? words.composer.pageWasClosed, ...(missing?.length ? [words.composer.without(missing)] : [])].join(" ");
      change(({ outbox }) => ({ outbox: [...outbox, { ...message, files, status: "failed", problem }] }));
    }
  }
}

beforeLeaving(() => {
  keeper.save(true);
  for (const message of data.get().outbox) if (isOnlyHere(message)) void leaveOnMac(message.key, true);
});

holdsBack(() => data.get().outbox.some(isUnderWay));

function update(key: string, changes: Partial<Outgoing>) {
  change(({ outbox }) => ({
    outbox: outbox.map((message) => (message.key === key ? { ...message, ...changes } : message)),
  }));
}
