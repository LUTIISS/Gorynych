import { say } from "@/api/calls";
import { problemText } from "@/api/request";
import { newKey } from "@/lib/key";
import { text as words } from "@/text";
import { change, data } from "./data";
import { modesSettled } from "./modes";
import type { Outgoing } from "./outbox";

export function sendMessage(chatId: string, text: string, to: string[]) {
  const message: Outgoing = {
    key: newKey(),
    chatId,
    text,
    to,
    status: "sending",
    after: data.get().cursor ?? 0,
  };
  change(({ outbox }) => ({ outbox: [...outbox, message] }));
  return deliver(message);
}

export function sendAgain(message: Outgoing) {
  update(message.key, { status: "sending", problem: undefined });
  return deliver(message);
}

export function discard(key: string) {
  change(({ outbox }) => ({ outbox: outbox.filter((message) => message.key !== key) }));
}

async function deliver({ key, chatId, text, to }: Outgoing) {
  // A mode chosen a moment ago has to be there before the message is.
  if (!(await modesSettled(to))) return update(key, { status: "failed", problem: words.mode.heldBack });
  try {
    const { seq } = await say(chatId, { key, text, to });
    // The stream may have been faster than this answer.
    const arrived = data.get().history[chatId]?.events.some((event) => event.seq === seq);
    if (arrived) discard(key);
    else update(key, { status: "sent", seq });
  } catch (error) {
    update(key, { status: "failed", problem: problemText(error) });
  }
}

function update(key: string, changes: Partial<Outgoing>) {
  change(({ outbox }) => ({
    outbox: outbox.map((message) => (message.key === key ? { ...message, ...changes } : message)),
  }));
}
