import type { Attachment, ChatEvent, Member } from "@/api/types";
import type { Choice } from "@/before/before";
import { way } from "@/files/files";
import { NOTHING } from "@/files/way";
import { takesAlong } from "@/state/luggage";
import type { Outgoing } from "@/state/outbox";
import { sendMessage } from "@/state/send";
import { createStore, useStore } from "@/state/store";

/** A message that has been answered and is being written anew. */
interface Changing {
  seq: number;
  words: string;
  to: readonly string[];
  /** Which files go back with it. */
  returns?: Choice;
  /** Why it is here again although it was sent. */
  problem?: string;
}

/** By chat. Whoever looks into another chat meanwhile finds it as it was left, and so does the page after a reload. */
export const changing = createStore<Readonly<Record<string, Changing>>>({});

export const useChanging = (chatId: string) => useStore(changing, (all) => all[chatId]);

/** Where the files of the message wait until it is sent. */
export const filesOfChange = (seq: number) => `change ${seq}`;

/** The files of a message, as if they had just been chosen. The Mac has them already. */
function takeFiles(seq: number, files: readonly Attachment[] = []) {
  if (files.length > 0) way.add(filesOfChange(seq), files.map((there) => ({ name: there.name, there })));
}

const filesThere = (seq: number) =>
  (way.held.get()[filesOfChange(seq)] ?? NOTHING).files.flatMap(({ state, there }) => (state === "there" && there ? [there] : []));

const left = takesAlong("changes of messages", () =>
  Object.entries(changing.get()).map(([chatId, change]) => ({ chatId, change, files: filesThere(change.seq) })),
);
for (const { chatId, change, files } of left ?? []) {
  changing.set({ ...changing.get(), [chatId]: change });
  takeFiles(change.seq, files);
}

/** Those who were asked and are still here. When all of them have left, everybody. */
const whom = ({ body }: ChatEvent, members: readonly string[]) => {
  const to = body.kind === "user" ? body.to.filter((id) => members.includes(id)) : [];
  return to.length > 0 ? to : members;
};

/** The message becomes a field, with its words, its files and those who were asked. */
export function beginChange(question: ChatEvent, members: readonly string[]) {
  const { chatId, seq, body } = question;
  if (body.kind !== "user") return;
  endChange(chatId);
  takeFiles(seq, body.files);
  changing.set({ ...changing.get(), [chatId]: { seq, words: body.text, to: whom(question, members) } });
}

/** The same message to the same ones, as if it was sent for the first time. */
export function sendOnceMore(question: ChatEvent, members: readonly Member[], version: string | undefined) {
  const { chatId, seq, body } = question;
  if (body.kind !== "user") return;
  endChange(chatId);
  takeFiles(seq, body.files);
  const to = whom(question, members.map(({ id }) => id));
  void sendMessage(chatId, body.text, [...to], { filesOf: filesOfChange(seq), instead: seq, way: version });
}

export function goOnChanging(chatId: string, change: Partial<Pick<Changing, "words" | "to" | "returns">>) {
  const now = changing.get()[chatId];
  if (now) changing.set({ ...changing.get(), [chatId]: { ...now, problem: undefined, ...change } });
}

/** It was sent, and nothing has come of it. Gives whether there is room for it: another message may be written anew by now. */
export function takeUpAgain({ chatId, instead: seq, text, to, files }: Outgoing, problem: string, returns: Choice): boolean {
  if (seq === undefined || changing.get()[chatId]) return false;
  takeFiles(seq, files);
  changing.set({ ...changing.get(), [chatId]: { seq, words: text, to, returns, problem } });
  return true;
}

export function endChange(chatId: string) {
  const { [chatId]: ended, ...others } = changing.get();
  if (!ended) return;
  way.letGo(filesOfChange(ended.seq));
  changing.set(others);
}
