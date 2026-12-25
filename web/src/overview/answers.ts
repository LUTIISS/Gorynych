import type { Chat, Item } from "@/api/types";
import { briefs } from "@/overview/brief";
import { takesAlong } from "@/state/luggage";
import { sendMessage } from "@/state/send";
import { createStore, useStore } from "@/state/store";

/** What the person says to a line of the overview: that something is not right yet, or how it shall be. */
export interface Answer {
  /** The line, */
  id: string;
  list: "check" | "decide";
  /** and its words. */
  about: string;
  words: string;
  /** Members who get it. */
  to: readonly string[];
}

type AllAnswers = Readonly<Record<string, readonly Answer[]>>;
type AllBegun = Readonly<Record<string, Answer>>;

const NONE: readonly Answer[] = [];

/** Those that wait for the others. They live as long as the page, like a message that is not sent. */
const answers = createStore<AllAnswers>(takesAlong("answers", (): AllAnswers => answers.get()) ?? {});

export const useAnswers = (chatId: string) => useStore(answers, (all) => all[chatId] ?? NONE);

/** What is being written right now. Whoever writes may want to look at the work once more, and closes the overview for that. */
const begun = createStore<AllBegun>(takesAlong("begun answers", (): AllBegun => begun.get()) ?? {});

export const useBegunAnswer = (chatId: string) => useStore(begun, (all) => all[chatId]);

const put = (chatId: string, change: (before: readonly Answer[]) => readonly Answer[]) =>
  answers.set({ ...answers.get(), [chatId]: change(answers.get()[chatId] ?? NONE) });

/** One line has one answer. Whoever writes another has thought better of it. */
export const collect = (chatId: string, answer: Answer) =>
  put(chatId, (before) => [...before.filter(({ id }) => id !== answer.id), answer]);

/** There is one field at a time. What stands in the one before is not lost, it waits with the others. */
export function beginAnswer(chatId: string, answer: Answer) {
  const before = begun.get()[chatId];
  if (before && before.id !== answer.id && before.words.trim() !== "") collect(chatId, before);
  begun.set({ ...begun.get(), [chatId]: answer });
}

export function leaveAnswer(chatId: string) {
  const { [chatId]: _over, ...others } = begun.get();
  begun.set(others);
}

export const dropAnswer = (chatId: string, id: string) => put(chatId, (before) => before.filter((one) => one.id !== id));

/**
 * Whoever has said it hears the answer. When it was the person themselves, or when that one has left, it is whoever has spoken
 * last. Only when that is not known everybody hears it.
 */
export function whomOf({ members }: Chat, { by }: Item, last?: string): string[] {
  const all = members.map(({ id }) => id);
  const one = [by, last].find((id) => id !== undefined && all.includes(id));
  return one ? [one] : all;
}

/** A new overview may come without a line that was answered already. What the person has written stays in its place. */
export function withAnswered(items: Item[], list: Answer["list"], answers: readonly Answer[]): Item[] {
  const all = new Map(items.map((item) => [item.id, item]));
  for (const { id, about, list: its } of answers) {
    if (its === list && !all.has(id)) all.set(id, { id, text: about, done: false });
  }
  return [...all.values()];
}

/** An empty line would end the quote. */
const wordsOf = ({ about, words }: Answer) => [`> ${about}`, ...words.trim().split(/\n+/)].join("\n");

/** One message for everybody who gets the same answers. */
export function messagesOf(all: readonly Answer[]): { to: string[]; text: string }[] {
  const byWhom = new Map<string, Answer[]>();
  for (const answer of all) {
    const key = [...answer.to].toSorted().join(" ");
    byWhom.set(key, [...(byWhom.get(key) ?? []), answer]);
  }
  return [...byWhom.values()].map((some) => ({ to: [...some[0]!.to], text: some.map(wordsOf).join("\n\n") }));
}

function send(chatId: string, all: readonly Answer[]) {
  for (const { to, text } of messagesOf(all)) void sendMessage(chatId, text, to);
  // From here on it stands in the chat, and is on the agents.
  for (const { id } of all) briefs.linesOf(chatId).edit({ do: "drop", id });
  put(chatId, (before) => before.filter((one) => !all.includes(one)));
}

export function sendAnswers(chatId: string) {
  const now = begun.get()[chatId];
  // One of them may be open again. It goes as it stands in its field.
  if (now && answers.get()[chatId]?.some(({ id }) => id === now.id)) {
    if (now.words.trim() !== "") collect(chatId, now);
    leaveAnswer(chatId);
  }
  send(chatId, answers.get()[chatId] ?? NONE);
}

/** Together with those that wait: one message is one piece of work. */
export function sendNow(chatId: string, answer: Answer) {
  collect(chatId, answer);
  sendAnswers(chatId);
}
