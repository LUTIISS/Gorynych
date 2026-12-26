import type { Attachment, Chat, ChatEvent, FilesWish } from "@/api/types";

/** A message on its way to the Mac. Lives only while the page is open. */
export interface Outgoing {
  /** The same for every attempt, so that a message that did arrive is not sent twice. */
  key: string;
  chatId: string;
  text: string;
  to: string[];
  /** A quick reply, as it stood there. */
  offered?: boolean;
  /** The message whose place it takes. */
  instead?: number;
  /** The version of the chat it is said in, when another one counts. */
  way?: string;
  /** Files that go back before anybody hears it. */
  returns?: FilesWish;
  /** Into the running work, instead of the line. */
  now?: boolean;
  /** Beside the words. Missing until all of them are on the Mac. */
  files?: Attachment[];
  /**
   * - `waiting`: until then, or until the message before it has gone;
   * - `away`: the Mac cannot be reached. It goes by itself when that is over;
   * - `failed`: only the person sends it again.
   */
  status: "waiting" | "sending" | "sent" | "away" | "failed";
  /** What it was in the field until then. The Mac ends that in the same moment. */
  begun?: string;
  /** Of one that has failed: the Mac keeps it, for every device. */
  kept?: boolean;
  /** Why it was not delivered, ready to show. */
  problem?: string;
  /** Of one that has failed: the line was gone for too long. Those that were written after it have waited for it and failed with it. */
  isLate?: boolean;
  /** Of one that has failed: it stood over the field, with those that wait. Until it is sent again it stays where it was. */
  inLine?: boolean;
  /** Known as soon as the Mac has answered. */
  seq?: number;
  /** The newest event of the chat at the moment of sending: the stored copy can only come later. */
  after: number;
}

/**
 * Messages that are not among the stored events yet. The stored copy may come before the answer to the request, and
 * after a broken connection it may come without any answer, so without a number it is recognised by its content.
 */
export function undelivered(outbox: Outgoing[], events: ChatEvent[]): Outgoing[] {
  const claimed = new Set<number>();
  const arrived = new Set<string>();

  for (const { key, seq } of outbox) {
    if (seq !== undefined && events.some((event) => event.seq === seq)) {
      claimed.add(seq);
      arrived.add(key);
    }
  }
  for (const message of outbox) {
    if (message.seq !== undefined) continue;
    const copy = events.find((event) => !claimed.has(event.seq) && isCopy(event, message));
    if (!copy) continue;
    claimed.add(copy.seq);
    arrived.add(message.key);
  }
  // The same list when nothing of it has come: a message in another chat is no news for this one.
  return arrived.size > 0 ? outbox.filter(({ key }) => !arrived.has(key)) : outbox;
}

/** Without those that stand in the line of the Mac: there they have the name they were sent with. */
export function notInLine(outbox: Outgoing[], { line = [] }: Pick<Chat, "line">): Outgoing[] {
  const isThere = ({ key }: Outgoing) => line.some(({ id }) => id === key);
  return outbox.some(isThere) ? outbox.filter((message) => !isThere(message)) : outbox;
}

function isCopy({ seq, chatId, body }: ChatEvent, message: Outgoing): boolean {
  if (body.kind !== "user" || chatId !== message.chatId || seq <= message.after) return false;
  // It has not even been on its way.
  if (message.status === "waiting" || !message.files) return false;
  const sameMembers = body.to.length === message.to.length && message.to.every((id) => body.to.includes(id));
  return sameMembers && body.text === message.text && idsOf(body.files) === idsOf(message.files);
}

const idsOf = (files: Attachment[] = []) => files.map(({ id }) => id).join();
