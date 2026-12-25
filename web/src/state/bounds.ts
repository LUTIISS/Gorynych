import { saveBounds } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Bounds, BoundsOfAll } from "@/api/types";
import { type Chain, inForce, NONE, ownOf, type Place, tidy, withOwn } from "@/bounds/bounds";
import { text } from "@/text";
import { change, data, useData } from "./data";
import { editNewChat, newChatDraft } from "./new-chat";
import { showNotice } from "./notice";
import { createStore, useStore } from "./store";

/** Chosen here and on their way to the Mac. They count at once. */
const wanted = createStore<Partial<Record<Place, Bounds>>>({});

/** The Mac is being told about these places. Resolves to whether it has taken the last choice. */
const telling = new Map<Place, Promise<boolean>>();

/** What each place has of its own, as the person has chosen it, even if the Mac has not agreed yet. */
const reader =
  (known: BoundsOfAll, chosen: ReturnType<typeof wanted.get>, inForm: Bounds | undefined) =>
  (place: Place): Bounds =>
    place === "new" ? (inForm ?? NONE) : (chosen[place] ?? ownOf(known, place));

const own = (place: Place) => reader(data.get().bounds, wanted.get(), newChatDraft.get().bounds)(place);

export function useOwnBounds(): (place: Place) => Bounds {
  const known = useData(({ bounds }) => bounds);
  const chosen = useStore(wanted, (value) => value);
  const inForm = useStore(newChatDraft, ({ bounds }) => bounds);
  return reader(known, chosen, inForm);
}

export const useInForce = (chain: Chain) => inForce(chain, useOwnBounds());

/** Only what is named changes, and `undefined` leaves it to the place above. Resolves to whether the Mac has taken it. */
export function changeBounds(place: Place, bounds: Bounds): Promise<boolean> {
  const next = tidy({ ...own(place), ...bounds });
  if (place === "new") {
    editNewChat({ bounds: next });
    return Promise.resolve(true);
  }
  wanted.set({ ...wanted.get(), [place]: next });
  const told = telling.get(place) ?? tell(place);
  if (wanted.get()[place]) telling.set(place, told);
  return told;
}

/** One at a time: two at once could come in the wrong order, and an agent would go further than the page says. */
async function tell(place: Exclude<Place, "new">): Promise<boolean> {
  for (;;) {
    const next = wanted.get()[place]!;
    let problem: { error: unknown } | undefined;
    try {
      await saveBounds(next, place === "everywhere" ? undefined : place);
    } catch (error) {
      problem = { error };
    }
    // Changed once more meanwhile, and that is told now.
    if (wanted.get()[place] !== next) continue;
    // The stream says the same, but maybe later, and until then the old ones would be seen.
    if (!problem) change(({ bounds }) => ({ bounds: withOwn(bounds, place, next) }));
    const { [place]: _told, ...others } = wanted.get();
    wanted.set(others);
    telling.delete(place);
    if (problem) showNotice(text.bounds.failed(problemText(problem.error)));
    return !problem;
  }
}

/** For whoever is about to send a message: nobody may go further with it than the page says. */
export const boundsSettled = async () => (await Promise.all(telling.values())).every(Boolean);
