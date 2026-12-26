import type { Chat, OtherMac, Project } from "@/api/types";
import { useData } from "@/state/data";
import type { Data } from "@/state/reduce";
import { isElsewhere, macOf } from "./mark";

type Known = Pick<Data, "projects" | "macs">;

let last: (Known & { all: Project[] }) | undefined;

/** The projects of this Mac, and behind them those of the others. The same list for as long as nothing has changed in it. */
export function everyProject({ projects, macs }: Known): Project[] {
  if (last?.projects !== projects || last.macs !== macs) {
    const others = macs.flatMap((mac) => mac.projects.map(({ id, name }): Project => ({ id, name, path: "", mac })));
    last = { projects, macs, all: others.length > 0 ? [...projects, ...others] : projects };
  }
  return last.all;
}

export const useEveryProject = () => useData(everyProject);

let own: { chats: Chat[]; ours: Chat[] } | undefined;

/** Without those of other Macs: for the board and whatever else is kept only here. */
export function ownChats({ chats }: Pick<Data, "chats">): Chat[] {
  if (own?.chats !== chats) own = { chats, ours: chats.some(({ id }) => isElsewhere(id)) ? chats.filter(({ id }) => !isElsewhere(id)) : chats };
  return own.ours;
}

/** The newest event that this page knows of. Another Mac counts its own, so there it is the newest that was read of that chat. */
export const newestIn = ({ cursor, history }: Pick<Data, "cursor" | "history">, chatId: string): number | undefined =>
  (isElsewhere(chatId) ? history[chatId]?.events.at(-1)?.seq : cursor) ?? undefined;

/** What a part is called, also one of another Mac. Its words are only known there. */
export const nameOfRole = ({ roles, macs }: Pick<Data, "roles" | "macs">, role: string | undefined): string | undefined =>
  role === undefined ? undefined : (isElsewhere(role) ? macs.flatMap((mac) => mac.roles) : roles).find(({ id }) => id === role)?.name;

/** The Mac on which a chat, a member or a project lives. Undefined for this one. */
export const useMacOf = (id: string): OtherMac | undefined => {
  const mac = macOf(id);
  return useData(({ macs }) => (mac === undefined ? undefined : macs.find(({ id }) => id === mac)));
};
