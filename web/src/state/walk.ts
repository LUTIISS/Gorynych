import type { Chat } from "@/api/types";
import { arrange, CLOCK, shownOf } from "@/lib/chats";
import { statusOf } from "@/lib/status";
import { everyProject } from "@/macs/everywhere";
import { apartNow } from "./apart";
import { data } from "./data";
import { newsNow } from "./away";
import { reading } from "./reading";
import { list, setting } from "./settings";
import { unfolded } from "./sidebar";

const arranged = () => {
  return arrange(data.get().chats, everyProject(data.get()), setting("pinned", list), [], newsNow(), apartNow());
};

/** The one after `from`, in a round or up to the end, or the first when `from` is not among them. */
function step(chats: Chat[], from: string | undefined, by: 1 | -1, isRound = true): Chat | undefined {
  const others = chats.filter(({ id }) => id !== from);
  if (others.length === 0) return undefined;
  const place = chats.findIndex(({ id }) => id === from);
  if (place === -1) return by === 1 ? chats[0] : chats.at(-1);
  return isRound ? chats[(place + by + chats.length) % chats.length] : chats[place + by];
}

/** Through the chats in the order and in the number in which the sidebar shows them. */
export function neighbour(open: string | undefined, by: 1 | -1, isRound = true): Chat | undefined {
  const { needsMe, meanwhile, kept, byClock, groups } = arranged();
  const folded = setting("folded", list);
  const important = (chat: Chat) => chat.id === open || statusOf(chat, reading.get()) !== "quiet";
  const seen = groups.flatMap(({ projectId, chats }) => {
    if (folded.includes(projectId)) return [];
    return unfolded.get().has(projectId) ? chats : shownOf(chats, important);
  });
  return step([...needsMe, ...meanwhile, ...kept, ...(folded.includes(CLOCK) ? [] : byClock), ...seen], open, by, isRound);
}

/** First those that wait for an answer, then those with something the person has not seen, wherever they are folded away. */
export function nextNeeding(open: string | undefined): Chat | undefined {
  const { needsMe, meanwhile, kept, byClock, groups } = arranged();
  const news = [...meanwhile, ...kept, ...byClock, ...groups.flatMap(({ chats }) => chats)].filter((chat) =>
    ["failed", "unread"].includes(statusOf(chat, reading.get())),
  );
  return step(needsMe, open, 1) ?? step(news, open, 1);
}

/** The one in which something has happened last, neither in the archive nor in the trash. */
export const lastOne = (): Chat | undefined =>
  data
    .get()
    .chats.filter((chat) => !chat.archived && !chat.deletedAt)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
