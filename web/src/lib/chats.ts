import type { Account, Chat, Member, Mode, Project } from "@/api/types";
import { matches } from "@/lib/words";

export type Place = "chats" | "archive" | "trash";

/** Each chat is in one place. The trash is stronger: a chat may have been in the archive before. */
export function placeOf({ archived, deletedAt }: Chat): Place {
  if (deletedAt) return "trash";
  return archived ? "archive" : "chats";
}

const DAY = 24 * 60 * 60_000;
const DAYS_IN_TRASH = 30;

/** How many days a chat in the trash has left, or 0 for the last one. The clock of the page may be a little behind. */
export function daysLeft(deletedAt: string, now: number): number {
  const left = Math.min(Date.parse(deletedAt) + DAYS_IN_TRASH * DAY - now, DAYS_IN_TRASH * DAY);
  return left > DAY ? Math.ceil(left / DAY) : 0;
}

export interface Group {
  projectId: string;
  /** Missing when the project has been removed from the list and its chats have stayed. */
  project?: Project;
  chats: Chat[];
}

export interface Arranged {
  /** Someone in the chat waits for the person. Such a chat is shown here and nowhere else, even out of the archive. */
  needsMe: Chat[];
  groups: Group[];
}

export const newestFirst = (a: Chat, b: Chat) => b.updatedAt.localeCompare(a.updatedAt);

export const waiting = ({ members }: Chat): Member[] => members.filter(({ state }) => state === "waiting");
export const working = ({ members }: Chat): Member[] =>
  members.filter(({ state }) => state === "working" || state === "starting");

export function arrange(chats: Chat[], projects: Project[]): Arranged {
  const sorted = chats.filter((chat) => placeOf(chat) !== "trash").toSorted(newestFirst);
  const needsMe = sorted.filter((chat) => waiting(chat).length > 0);
  const groups = new Map<string, Group>();
  for (const chat of sorted) {
    if (chat.archived || waiting(chat).length > 0) continue;
    const { projectId } = chat;
    const group = groups.get(projectId) ?? { projectId, project: projects.find(({ id }) => id === projectId), chats: [] };
    group.chats.push(chat);
    groups.set(projectId, group);
  }
  return { needsMe, groups: [...groups.values()] };
}

/** "needs": somebody waits for the person. "free": nobody is at work. */
export type Activity = "needs" | "working" | "free";

export interface Filters {
  /** Words of the title. */
  words?: string;
  projectId?: string;
  accountId?: string;
  activity?: Activity;
}

export function filterChats(chats: Chat[], { words = "", projectId, accountId, activity }: Filters): Chat[] {
  return chats.filter((chat) => {
    if (projectId && chat.projectId !== projectId) return false;
    if (accountId && !chat.members.some((member) => member.accountId === accountId)) return false;
    if (activity && activityOf(chat) !== activity) return false;
    return matches(chat.title, words);
  });
}

function activityOf(chat: Chat): Activity {
  if (waiting(chat).length > 0) return "needs";
  return working(chat).length > 0 ? "working" : "free";
}

/** The lately used first, then those without chats by name. */
export function lately(projects: Project[], chats: Chat[]): Project[] {
  const used = new Map<string, string>();
  for (const { projectId, updatedAt } of chats) {
    if (updatedAt > (used.get(projectId) ?? "")) used.set(projectId, updatedAt);
  }
  return projects.toSorted((a, b) => {
    const [one = "", other = ""] = [used.get(a.id), used.get(b.id)];
    return other.localeCompare(one) || a.name.localeCompare(b.name, "ru");
  });
}

export interface Settings {
  model?: string;
  mode: Mode;
}

export interface Suggestion {
  projectId?: string;
  /** By account. */
  members: Record<string, Settings>;
}

/**
 * What a new chat begins with: the same project and the same subscriptions as last time, so the usual chat takes one
 * press. How much a member may do without asking is repeated only inside the same project.
 */
export function suggest(chats: Chat[], projects: Project[], accounts: Account[], wanted?: string): Suggestion {
  const sorted = chats.filter((chat) => placeOf(chat) !== "trash").toSorted(newestFirst);
  const exists = (projectId: string | undefined) => projects.some(({ id }) => id === projectId);
  const lastProject = sorted.find(({ projectId }) => exists(projectId))?.projectId;
  const onlyProject = projects.length === 1 ? projects[0]!.id : undefined;
  const projectId = exists(wanted) ? wanted : (lastProject ?? onlyProject);

  const ready = accounts.filter(({ status }) => status === "ready");
  const sameProject = sorted.find((chat) => chat.projectId === projectId);
  const last = sameProject ?? sorted[0];
  const members: Suggestion["members"] = {};
  for (const { accountId, model, mode } of last?.members ?? []) {
    if (ready.some(({ id }) => id === accountId)) members[accountId] = { model, mode: sameProject ? mode : "program" };
  }
  if (Object.keys(members).length === 0 && ready.length === 1) members[ready[0]!.id] = { mode: "program" };
  return { projectId, members };
}
