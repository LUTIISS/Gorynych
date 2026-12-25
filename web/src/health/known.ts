import { wantsOf } from "@/health/health";
import { sizeText } from "@/lib/size";
import { useData } from "@/state/data";
import { outside } from "@/state/outside";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** Nobody is asked for it: every page hears of these by itself. How much memory there is, and who is silent, it does not know. */
const UNASKED = { since: "", programs: [], parts: [], isTight: false };

function useKnownWants() {
  const room = useData((data) => data.room);
  const accounts = useData((data) => data.accounts);
  const chats = useData((data) => data.chats);
  const copies = useData((data) => data.copies);
  const way = useStore(outside, (value) => value);
  return wantsOf({ health: UNASKED, room, accounts, chats, copies, outside: way });
}

/** For the list of the settings: how it is, in a word or two. */
export function useStateWord(): string {
  return useKnownWants().length === 0 ? text.health.fine : text.health.look;
}

/** What goes wrong and is said nowhere else over the settings: the address and the subscriptions have words of their own there. */
export function useTrouble(): { words: string } | undefined {
  const words = text.health;
  for (const want of useKnownWants()) {
    if (want.kind === "room") return { words: words.room(sizeText(want.left)) };
    if (want.kind === "copies") return { words: words.copies };
  }
  return undefined;
}
