import { say } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Attachment } from "@/api/types";
import { allThere, forgetOnMac, way } from "@/files/files";
import { NOTHING } from "@/files/way";
import { newKey } from "@/lib/key";
import { text as words } from "@/text";
import { onTheWayToLine } from "@/waiting/waiting";
import { change, data, putChat } from "./data";
import { modesSettled } from "./modes";
import type { Outgoing } from "./outbox";

interface SendOptions {
  /** The place whose files go along, also those that are still on their way to the Mac. */
  filesOf?: string;
  /** A quick reply, as it stood there. The Mac learns nothing from it about how the person talks. */
  offered?: boolean;
  /** Whoever is at work reads it in the middle of the answer. */
  now?: boolean;
}

export function sendMessage(chatId: string, text: string, to: string[], { filesOf, offered, now }: SendOptions = {}) {
  const key = newKey();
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
    files,
    status: turnOf(chatId, files),
    after: data.get().cursor ?? 0,
  };
  change(({ outbox }) => ({ outbox: [...outbox, message] }));
  return send(message);
}

export function sendAgain({ key, chatId, files, ...rest }: Outgoing) {
  // What has arrived before is not sent again.
  way.again(key);
  const message: Outgoing = { ...rest, key, chatId, files, status: turnOf(chatId, files, key), problem: undefined };
  update(key, message);
  return send(message);
}

/** The person does not want it any more. */
export function discard(key: string) {
  const files = find(key)?.files ?? [];
  putAway(key);
  for (const chosen of heldBy(key)) way.takeBack(key, chosen.key);
  for (const { id } of files) forgetOnMac(id);
}

/** Every message on its way, until it is told how it went. */
const going = new Map<string, Promise<void>>();

function send(message: Outgoing) {
  const { key, chatId } = message;
  const before = waitingBefore(chatId, key).map((earlier) => going.get(earlier.key));
  const told = deliver(message, before).finally(() => going.delete(key));
  going.set(key, told);
  return told;
}

async function deliver({ key, chatId, text, to, offered, now, files, status }: Outgoing, before: (Promise<void> | undefined)[]) {
  let there = files;
  if (status === "waiting") {
    const chosen = await way.settled(key);
    // One that waits for its files is not overtaken by what was written after it.
    await Promise.all(before);
    // Put away meanwhile.
    if (!find(key)) return;
    there ??= allThere(chosen);
    if (!there) return fail(key, chosen.find(({ state }) => state === "failed")?.problem);
    update(key, { status: "sending", files: there });
    way.letGo(key);
  }
  // A mode chosen a moment ago has to be there before the message is.
  if (!(await modesSettled(to))) return fail(key, words.mode.heldBack);
  try {
    const beside = there?.length ? there.map(({ id }) => id) : undefined;
    const said = await say(chatId, { key, text, files: beside, to, offered, now });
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
  } catch (error) {
    fail(key, problemText(error));
  }
}

/** It stays where it has stood. Otherwise it would jump each time somebody begins or ends. */
function fail(key: string, problem?: string) {
  const { chats, outbox } = data.get();
  const chat = chats.find(({ id }) => id === find(key)?.chatId);
  const own = outbox.filter(({ chatId }) => chatId === chat?.id);
  const inLine = chat !== undefined && onTheWayToLine(chat, own).some((message) => message.key === key);
  update(key, { status: "failed", problem, inLine });
}

const find = (key: string) => data.get().outbox.find((message) => message.key === key);

const heldBy = (key: string) => (way.held.get()[key] ?? NOTHING).files;

function filesThere(key: string): Attachment[] | undefined {
  const there = allThere(heldBy(key));
  if (there) way.letGo(key);
  return there;
}

/** Those of a chat that wait and were written earlier than this one, or than whatever comes next. */
function waitingBefore(chatId: string, key?: string): Outgoing[] {
  const { outbox } = data.get();
  const end = outbox.findIndex((message) => message.key === key);
  return outbox.slice(0, end === -1 ? undefined : end).filter((one) => one.chatId === chatId && one.status === "waiting");
}

/** It goes at once, or waits for its own files and for those before it. */
const turnOf = (chatId: string, files: Attachment[] | undefined, key?: string) =>
  files && waitingBefore(chatId, key).length === 0 ? "sending" : "waiting";

const putAway = (key: string) => change(({ outbox }) => ({ outbox: outbox.filter((message) => message.key !== key) }));

function update(key: string, changes: Partial<Outgoing>) {
  change(({ outbox }) => ({
    outbox: outbox.map((message) => (message.key === key ? { ...message, ...changes } : message)),
  }));
}
