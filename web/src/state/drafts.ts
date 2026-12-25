import { endBegun, keepBegun } from "@/api/calls";
import { Problem } from "@/api/request";
import { newKey } from "@/lib/key";
import { isChatOutside } from "@/lib/windows";
import { data } from "./data";
import { createKeeper, type Draft } from "./keeper";
import { takesAlong } from "./luggage";
import { useStore } from "./store";

/** The place of the form of a new chat, among the ids of the chats. */
export const NEW = "new";

const listeners = new Set<(place: string, draft: Draft | undefined) => void>();

/**
 * What stands in the fields of this page. The Mac has it a second later, so it is there after a reload and on every other
 * device. What one of those has changed comes into the field as well, unless something is unsaved in it.
 */
export const keeper = createKeeper({
  page: newKey(),
  newId: newKey,
  keep: keepBegun,
  end: endBegun,
  whyNot: (error) => (error instanceof Problem && error.code !== "no_connection" ? error.code : undefined),
  chatOf: (place) => (place === NEW ? undefined : place),
  placeOf: ({ chatId }) => chatId ?? NEW,
  isElsewhere: isChatOutside,
  changed(place, draft) {
    for (const tell of listeners) tell(place, draft);
  },
});

const left = takesAlong("drafts", keeper.unsaved);
if (left) keeper.goOnWith(left);

/** Hears what has come into a field from outside, and at once what stands there already. */
export function whenChanged(tell: (place: string, draft: Draft | undefined) => void) {
  listeners.add(tell);
  for (const [place, draft] of Object.entries(keeper.drafts.get())) tell(place, draft);
}

export function useDraft(place: string): Draft | undefined {
  return useStore(keeper.drafts, (all) => all[place]);
}

export const readDraft = (place: string) => keeper.drafts.get()[place]?.words ?? "";
export const keepDraft = (place: string, words: string) => keeper.write(place, { words });

let heard: unknown;

function hear() {
  const { ready, begun } = data.get();
  if (!ready || begun === heard) return;
  heard = begun;
  keeper.hear(begun);
}

if (typeof window !== "undefined") {
  hear();
  data.subscribe(hear);
  // The window of a chat may have been closed, and its words come back into this one.
  window.addEventListener("focus", () => {
    heard = undefined;
    hear();
  });
}
