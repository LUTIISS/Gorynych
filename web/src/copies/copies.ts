import { useEffect, useState } from "react";
import { makeCopy, readCopies, returnFromCopy, revealCopies, setCopiesFolder } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Copies } from "@/api/types";
import { change, data, useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { useSession } from "@/state/session";
import { text } from "@/text";

/** Stands for the copies where a folder is chosen (dialogs/folders.tsx). No id of a project looks like this. */
export const FOR_COPIES = "*copies";

const put = (copies: Copies) => change(() => ({ copies }));

/** Asked for by whoever shows them. Every change after that comes by itself. */
export function useCopies(): { copies: Copies | undefined; problem: string | undefined; again(): void } {
  const copies = useData((data) => data.copies);
  const lost = useSession((session) => session.lost);
  const [problem, setProblem] = useState<string>();
  const ask = () => {
    setProblem(undefined);
    readCopies().then(put, (error: unknown) => setProblem(problemText(error)));
  };
  // Also when the connection is back: what has happened meanwhile was told to nobody.
  useEffect(() => {
    if (!lost) ask();
  }, [lost]);
  return { copies, problem: copies ? undefined : problem, again: ask };
}

/** Something has come back, also when the person is somewhere else by now. It may have begun and ended between two looks. */
export const hasReturned = (before: Copies | undefined, now: Copies | undefined): boolean =>
  before !== undefined && now?.returned !== undefined && now.returned.ended !== before.returned?.ended;

let last = data.get().copies;
data.subscribe(() => {
  const { copies } = data.get();
  if (copies === last) return;
  if (hasReturned(last, copies)) showNotice(text.copies.returned(copies?.returned?.chats ?? 0, copies?.returned?.asksAgain ?? false));
  last = copies;
});

async function attempt(act: () => Promise<unknown>): Promise<boolean> {
  try {
    await act();
    return true;
  } catch (error) {
    showNotice(text.copies.problem(problemText(error)));
    return false;
  }
}

export const copyNow = () => attempt(makeCopy);
export const giveBack = (name: string) => attempt(() => returnFromCopy(name));
export const showInFinder = (name?: string) => attempt(() => revealCopies(name));
/** For a dialog that shows by itself why it has not worked. `null` is the usual one. */
export const keepIn = async (path: string | null) => put(await setCopiesFolder(path));
