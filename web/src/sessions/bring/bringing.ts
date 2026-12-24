import { bringSessions, sawBringing, stopBringing, takeBack } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Bringing, BringWish, Offer } from "@/api/types";
import { askAgain } from "@/sessions/shelf";
import { data, useData } from "@/state/data";
import { readMode } from "@/state/new-chat";
import { showNotice } from "@/state/notice";
import { setting } from "@/state/settings";
import { text } from "@/text";

export const goesOn = ({ stage }: Bringing): boolean => stage === "looking" || stage === "working";

/** What is worth a word: while it goes on, and after that until the person has read how it has ended. */
export function useBringing(): Bringing | undefined {
  return useData(({ bringing }) => (bringing && (goesOn(bringing) || !bringing.seen) ? bringing : undefined));
}

/** How many would come. */
export function countOf({ total, month, places }: Offer, wish: BringWish): number {
  if (wish.folder !== undefined) return places.find(({ folder }) => folder === wish.folder)?.total ?? 0;
  return wish.month ? month : total;
}

/**
 * Many have come, or have gone again. While they still come, the list would only be asked for in vain. A few may have come
 * between two looks, so that nobody has seen it go on.
 */
export const hasChanged = (before: Bringing | undefined, now: Bringing | undefined): boolean =>
  now === undefined ? before !== undefined : !goesOn(now) && now.at !== before?.at;

let last = data.get().bringing;
data.subscribe(() => {
  const { bringing } = data.get();
  if (bringing === last) return;
  const isNews = hasChanged(last, bringing);
  last = bringing;
  if (isNews) askAgain();
});

/** What comes of it is told by the stream, and a refusal by a notice. */
async function attempt(act: () => Promise<unknown>): Promise<boolean> {
  try {
    await act();
    return true;
  } catch (error) {
    showNotice(text.bringing.problem(problemText(error)));
    return false;
  }
}

export const bring = (wish: BringWish) => attempt(() => bringSessions(wish, setting("mode", readMode)));

export const stop = () => attempt(stopBringing);

export const seen = () => attempt(sawBringing);

/** For a dialog that shows by itself why it has not worked. */
export async function undo() {
  const { gone, kept } = await takeBack();
  showNotice(text.bringing.undone(gone, kept));
}
