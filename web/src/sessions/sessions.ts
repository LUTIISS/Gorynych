import type { Account, Project, Provider, Session } from "@/api/types";
import type { Filters } from "@/lib/chats";
import { locale } from "@/lib/language";
import { shortPath } from "@/lib/path";
import { isSameDay } from "@/lib/time";
import { matches } from "@/lib/words";
import { text } from "@/text";

/** Ids belong to their programs, so two of them may have the same one. */
export const keyOf = ({ accountId, id }: Pick<Session, "accountId" | "id">) => `${accountId} ${id}`;

const newestFirst = (a: Session, b: Session) => b.at.localeCompare(a.at);
const byTitle = (a: Session, b: Session) => a.title.localeCompare(b.title, locale) || a.id.localeCompare(b.id);

/**
 * Those at work first, by name, then those that wait, the freshest first. At work the time changes with every word, and a
 * row that changes its place all the time cannot be pressed.
 */
export function inOrder(live: Session[]): Session[] {
  return [
    ...live.filter((one) => one.live === "working").toSorted(byTitle),
    ...live.filter((one) => one.live !== "working").toSorted(newestFirst),
  ];
}

/** A list that was asked for a while ago, with what has begun and ended in a terminal since then. */
export function withLive(listed: Session[], live: Session[]): Session[] {
  const now = new Map(live.map((one) => [keyOf(one), one]));
  const known = new Set(listed.map(keyOf));
  return [
    ...live.filter((one) => !known.has(keyOf(one))),
    ...listed.map((one) => now.get(keyOf(one)) ?? (one.live ? { ...one, live: undefined } : one)),
  ];
}

/** Goes on with the whole memory. Everybody else is told in words what was said, another subscription of Codex too. */
export const remembers = ({ accountId, provider }: Session, account: Account): boolean =>
  account.id === accountId || (provider === "claude" && account.provider === "claude");

const isHome = (folder: string) => /^\/Users\/[^/]+$/.test(folder);

/** Where it goes on: the project with the part of it, and otherwise the folder. */
export function whereOf({ folder }: Pick<Session, "folder">, project?: Project): string {
  if (!project) return isHome(folder) ? text.folders.home : shortPath(folder);
  if (folder === project.path) return project.name;
  if (folder.startsWith(`${project.path}/`)) return `${project.name}${folder.slice(project.path.length)}`;
  return `${project.name}, ${text.trees.inCopy(folder.split("/").at(-1)!)}`;
}

export interface Wanted {
  /** Of the title or of the place. */
  words?: string;
  provider?: Provider;
  projectId?: string;
}

export function filterSessions(sessions: Session[], { words = "", provider, projectId }: Wanted, projects: Project[]) {
  return sessions.filter((one) => {
    if (provider && one.provider !== provider) return false;
    if (projectId && one.projectId !== projectId) return false;
    return matches(`${one.title} ${whereOf(one, projects.find(({ id }) => id === one.projectId))}`, words);
  });
}

/** What is open in a terminal, on the page of chats: a terminal at its prompt asks for nothing, so nobody waits there. */
export function filterOpen(open: Session[], { words = "", projectId, accountId, activity }: Filters): Session[] {
  // Nor does the clock speak there.
  if (activity === "needs" || activity === "clock") return [];
  return open.filter((one) => {
    if (projectId && one.projectId !== projectId) return false;
    if (accountId && one.accountId !== accountId) return false;
    if (activity && (one.live === "working") !== (activity === "working")) return false;
    return matches(one.title, words);
  });
}

export interface Day {
  /** A moment of that day. */
  at: string;
  sessions: Session[];
}

export interface ByDay {
  live: Session[];
  days: Day[];
}

/** What is open in a terminal, and the rest by the day on which something was last said, the newest first. */
export function byDay(sessions: Session[]): ByDay {
  const days: Day[] = [];
  for (const one of sessions.filter(({ live }) => !live).toSorted(newestFirst)) {
    const last = days.at(-1);
    if (last && isSameDay(one.at, Date.parse(last.at))) last.sessions.push(one);
    else days.push({ at: one.at, sessions: [one] });
  }
  return { live: inOrder(sessions.filter(({ live }) => live)), days };
}

/** The same places as before, with what is new about each. For the time a pointer is over the list. */
export function inPlace(before: ByDay, now: ByDay): ByDay {
  const known = new Map([...now.live, ...now.days.flatMap(({ sessions }) => sessions)].map((one) => [keyOf(one), one]));
  const fresh = (sessions: Session[]) => sessions.flatMap((one) => known.get(keyOf(one)) ?? []);
  return {
    live: fresh(before.live),
    days: before.days.map(({ at, sessions }) => ({ at, sessions: fresh(sessions) })).filter(({ sessions }) => sessions.length > 0),
  };
}
