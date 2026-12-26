import type { FileBefore, FileHand, FilesBefore, FilesWish } from "@/api/types";
import { text } from "@/text";

/**
 * Which files go back. Nothing does before the person has said so: an Enter must never throw files away. `rest`: all that nobody else
 * has had in hand, also what comes to it later. `own`: where the person has decided for one of them.
 */
export interface Choice {
  rest: boolean;
  own: Readonly<Record<string, boolean>>;
}

export const NONE: Choice = { rest: false, own: {} };
export const ALL: Choice = { rest: true, own: {} };

/** A file may be called `constructor`. */
const said = ({ own }: Choice, { name }: FileBefore): boolean | undefined => (Object.hasOwn(own, name) ? own[name] : undefined);

export const isChosen = (choice: Choice, file: FileBefore): boolean => !file.but && (said(choice, file) ?? (choice.rest && file.ours));

export const chosenOf = ({ files }: FilesBefore, choice: Choice): FileBefore[] => files.filter((file) => isChosen(choice, file));

export const chosenToo = (choice: Choice, { name }: FileBefore, isWanted: boolean): Choice => ({ ...choice, own: { ...choice.own, [name]: isWanted } });

/** For the one tick that stands for all of them. */
export function wholeOf(list: FilesBefore, choice: Choice): boolean | "mixed" {
  if (chosenOf(list, choice).length === 0) return false;
  return isWhole(list, choice) || "mixed";
}

const isWhole = ({ files }: FilesBefore, choice: Choice) => choice.rest && files.every((file) => !file.ours || isChosen(choice, file));

/** Nothing of these answers is left in the files. */
export const nothingLeft = ({ others = 0 }: FilesBefore): string => (others > 0 ? text.before.onlyOthers(others) : text.before.same);

/** What the Mac is told. Nothing when nothing goes back. */
export function wishOf(list: FilesBefore | undefined, choice: Choice): FilesWish | undefined {
  const files = list ? chosenOf(list, choice).map(({ name, version }) => ({ name, version })) : [];
  return files.length > 0 ? { files, rest: isWhole(list!, choice) } : undefined;
}

/** Those that go back by themselves, those that somebody else has touched as well, and those that cannot. */
export function groupsOf({ files }: FilesBefore) {
  const can = files.filter(({ but }) => !but);
  return { own: can.filter(({ ours }) => ours), others: can.filter(({ ours }) => !ours), closed: files.filter(({ but }) => but) };
}

/** `nameOf`: a member of this chat. */
export function handsOf(hands: readonly FileHand[] = [], nameOf: (memberId: string) => string): string[] {
  const words = text.before;
  const name = (hand: FileHand) => {
    if (hand.who === "chat") return hand.title ? words.chat(hand.title) : words.lostChat;
    return hand.who === "you" ? words.you : nameOf(hand.memberId);
  };
  return [...new Set(hands.map(name))];
}

/** What becomes of a file, as far as it is not the usual: it is as it was. */
export function fateOf(file: FileBefore, nameOf: (memberId: string) => string): string | undefined {
  const words = text.before;
  if (file.but) return words.but[file.but];
  if (file.ours) {
    const fate = [file.how === "back" ? undefined : words.how[file.how], file.byCommand ? words.duringCommand : undefined];
    return fate.filter(Boolean).join(", ") || undefined;
  }
  const hands = handsOf(file.by, nameOf);
  return `${words.hands(hands)} ${words.howShared[file.how]}`;
}
