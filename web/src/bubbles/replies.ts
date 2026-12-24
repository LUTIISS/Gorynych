import { useEffect, useState } from "react";
import { changeLearned, type Learning, readFirstReplies, readReplies } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Reply } from "@/api/types";
import { hideNotice, showNotice } from "@/state/notice";
import { setSettings, setting } from "@/state/settings";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";
import { conceptOf } from "./bubbles";
import { FIRST, readBubbles } from "./settings";

/**
 * The row waits so long for the words of the person, in milliseconds, because nothing that stands there may move when they
 * come. Usually they are there at once.
 */
const PATIENCE = 1500;

/** So many moments are remembered. Whoever comes back to a chat sees the same row at once. */
const REMEMBERED = 40;

const NONE: Reply[] = [];

interface Answer {
  replies: Reply[];
  /** Something was taken back since then, and the Mac is asked again. */
  isOld?: boolean;
}

/** What the Mac has answered, by the moment it was asked about. */
const answers = createStore<Readonly<Record<string, Answer>>>({});
const asked = new Set<string>();

const everyAnswer = (next: (answer: Answer) => Answer) =>
  answers.set(Object.fromEntries(Object.entries(answers.get()).map(([moment, answer]) => [moment, next(answer)])));

async function ask(moment: string, read: () => Promise<Reply[]>) {
  if (asked.has(moment)) return;
  asked.add(moment);
  // Without an answer there is the row as it always was, and nobody has to hear why.
  const replies = await read().catch(() => NONE);
  asked.delete(moment);
  const { [moment]: _before, ...others } = answers.get();
  const last = Object.entries(others).slice(1 - REMEMBERED);
  answers.set({ ...Object.fromEntries(last), [moment]: { replies } });
}

/** Undefined while it is worth waiting for them. */
function useAnswer(moment: string | undefined, read: () => Promise<Reply[]>): Reply[] | undefined {
  const answer = useStore(answers, (all) => (moment === undefined ? undefined : all[moment]));
  const [late, setLate] = useState<string>();
  const isWanted = moment !== undefined && (!answer || answer.isOld === true);
  useEffect(() => {
    if (!isWanted) return;
    void ask(moment, read);
    const timer = setTimeout(() => setLate(moment), PATIENCE);
    return () => clearTimeout(timer);
  }, [moment, isWanted]);
  return answer?.replies ?? (late === moment ? NONE : undefined);
}

/** What the person often says at this point of a chat. `point`: the event it has come to. Undefined: nobody wants to know. */
export const useReplies = (chatId: string, point: number | undefined) =>
  useAnswer(point === undefined ? undefined : `${chatId} ${point}`, () => readReplies(chatId));

/** What they often begin with in a project. `chats`: how many there are, because after every new one it may be something else. */
export const useFirstReplies = (projectId: string | undefined, chats: number) =>
  useAnswer(projectId && `new ${projectId} ${chats}`, () => readFirstReplies(projectId!)) ?? NONE;

/** Into the person's own set. Ours in it, which nobody has chosen, come after it, and what means the same goes. */
export function withKept(own: string[], { words, concept }: Reply): string[] {
  const left = own.filter((one) => concept === undefined || conceptOf(one) !== concept);
  const place = left.findIndex((one) => FIRST.includes(one));
  return left.toSpliced(place === -1 ? left.length : place, 0, words);
}

/** Among the person's own from now on, and offered in every moment. */
export async function keep(reply: Reply) {
  const { words } = reply;
  const before = setting("bubbles", (value) => value);
  const isKept = await setSettings({ bubbles: withKept(setting("bubbles", readBubbles), reply) });
  const back = () => {
    hideNotice();
    void setSettings({ bubbles: before ?? null });
  };
  if (isKept) showNotice(text.bubbles.kept(words), { label: text.actions.undo, run: back });
}

/** Told what is left after a change. */
type OnLeft = (left: Reply[]) => void;

/** Neither in these words nor in others. */
export const never = ({ words }: Reply, onLeft?: OnLeft) =>
  learn({ do: "never", words }, text.bubbles.neverAgain(words), onLeft);

/** Everything, and what was said until now does not count any more. */
export const forget = (onLeft?: OnLeft) => learn({ do: "forget" }, text.bubbles.forgotten, onLeft);

async function learn(change: Learning, words: string, onLeft?: OnLeft) {
  if (!(await changed(change, onLeft))) return;
  const back = () => {
    hideNotice();
    void changed({ do: "back" }, onLeft);
  };
  showNotice(words, { label: text.actions.undo, run: back });
}

async function changed(change: Learning, onLeft?: OnLeft): Promise<boolean> {
  try {
    // Apart from the call: what stands inside `onLeft?.(…)` is not even done when nobody listens.
    const left = await changeLearned(change);
    onLeft?.(left);
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
    return false;
  }
  if (change.do === "never") everyAnswer(({ replies }) => ({ replies: replies.filter(({ words }) => words !== change.words) }));
  else if (change.do === "forget") everyAnswer(() => ({ replies: NONE }));
  // What stands there stays until the Mac has said what comes back.
  else everyAnswer(({ replies }) => ({ replies, isOld: true }));
  return true;
}
