import type { Account, Away, Chat, Check, Member, Mode, Project, Role, Session, Usual } from "@/api/types";
import { locale } from "@/lib/language";
import { matches } from "@/lib/words";
import { isElsewhere } from "@/macs/mark";
import { inOrder, keyOf, whereOf } from "@/sessions/sessions";
import { withRole } from "@/together/roles";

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

/** The name of its project. One that is not in the list has at least a folder, and that of the person has no name. */
export function placeName({ projectId, place }: Chat, projects: Project[]): string | undefined {
  const project = projects.find(({ id }) => id === projectId);
  if (project?.mac) return `${project.name}, ${project.mac.name}`;
  if (project || !place) return project?.name;
  const where = whereOf({ folder: place });
  return where.split("/").at(-1) || where;
}

export interface Group {
  projectId: string;
  /** Missing when the project has been removed from the list and its chats have stayed. */
  project?: Project;
  pinned: boolean;
  /** The freshest first. */
  chats: Chat[];
  /** Conversations that are open in a terminal and are no chats yet. */
  terminal: Session[];
}

export interface Arranged {
  /** Someone in the chat waits for the person. Such a chat is shown here and nowhere else, even out of the archive. */
  needsMe: Chat[];
  /** What has ended while the person was away and was not looked at yet, the newest first. These too are nowhere else. */
  meanwhile: Chat[];
  /** What the person has pinned, in the order in which they did it. */
  kept: Chat[];
  /** Where the clock speaks, the one with the soonest next time first. */
  byClock: Chat[];
  groups: Group[];
  /** Open in a terminal, in folders that belong to no project. */
  elsewhere: Session[];
}

export const newestFirst = (a: Chat, b: Chat) => b.updatedAt.localeCompare(a.updatedAt);

export const waiting = ({ members }: Chat): Member[] => members.filter(({ state }) => state === "waiting");
/** Their ids: an open ask of anybody else is one that the mode is just answering. */
export const waitingIds = (chat: Chat): ReadonlySet<string> => new Set(waiting(chat).map(({ id }) => id));
/** Also whoever has the word already and begins in a moment: between two rounds of a check nobody is seen at work. */
export const isAtWork = ({ state, queued }: Member): boolean => state === "idle" ? queued > 0 : state !== "waiting";
export const working = ({ members }: Chat): Member[] => members.filter(isAtWork);
/** Whose heads stand before the title of a chat: those who wait for the person, and those who work. */
export const headsOf = (chat: Chat): { members: Member[]; checker?: string } => ({
  members: [...waiting(chat), ...working(chat)],
  checker: chat.check?.by,
});
/** The one who checks is at it, and the others have nothing to do until then. */
export function checking(chat: Chat): Member | undefined {
  const [first, ...others] = working(chat);
  return others.length === 0 && first?.id === chat.check?.by ? first : undefined;
}

/** When nobody was here, and what has come of it. */
export interface News extends Away {
  /** The chat that is open and was opened from among them. It keeps its place, or the others would move with every one that is read. */
  opened?: string;
}

/** What ends after the person has come back is seen coming, and stands in its project. */
function isNews({ since, until, opened }: News, chat: Chat): boolean {
  const at = Date.parse(chat.updatedAt);
  const isOver = waiting(chat).length + working(chat).length === 0;
  return (chat.unread || chat.id === opened) && isOver && at > Date.parse(since) && at <= Date.parse(until);
}

/** Chats that stand over the projects because the person wants them there. */
export interface Apart {
  /** The pinned ones. */
  kept?: readonly string[];
  /** When the clock speaks next in a chat. */
  byClock?: ReadonlyMap<string, number>;
}

/**
 * Every project with its chats: the pinned ones first, then by the last change, then those in which only a terminal is
 * open, and at the end those where nothing goes on. The time of a terminal does not count: it changes with every word.
 * `news`: only if the person has just come back.
 */
export function arrange(
  chats: Chat[],
  projects: Project[],
  pinned: string[] = [],
  terminal: Session[] = [],
  news?: News,
  { kept: pins = [], byClock: times }: Apart = {},
): Arranged {
  const sorted = chats.filter((chat) => placeOf(chat) !== "trash").toSorted(newestFirst);
  const needsMe = sorted.filter((chat) => waiting(chat).length > 0);
  // Chats that lie elsewhere still are the last change of their project.
  const live = sorted.filter((chat) => !chat.archived);
  const meanwhile = news ? live.filter((chat) => isNews(news, chat)) : [];
  const taken = new Set([...needsMe, ...meanwhile]);
  const kept = pins.flatMap((id) => live.find((chat) => chat.id === id && !taken.has(chat)) ?? []);
  for (const chat of kept) taken.add(chat);
  const byClock = live
    .filter((chat) => times?.has(chat.id) && !taken.has(chat))
    .toSorted((one, other) => times!.get(one.id)! - times!.get(other.id)!);
  const elsewhere = new Set([...taken, ...byClock]);
  const ordered = inOrder(terminal);
  // A project of another Mac stands here for its chats. Without any it is only a name.
  const others = projects.filter(({ mac }) => !mac).toSorted(byName).map(({ id }) => id);
  const inTerminal = others.filter((id) => ordered.some(({ projectId }) => projectId === id));
  const ids = new Set([...live.map(({ projectId }) => projectId), ...inTerminal, ...others]);
  const groups = [...ids].flatMap((projectId): Group[] => {
    const project = projects.find(({ id }) => id === projectId);
    const own = live.filter((chat) => chat.projectId === projectId && !elsewhere.has(chat));
    // Of a project that is not in the list any more only its chats are left.
    if (!project && own.length === 0) return [];
    const open = project ? ordered.filter((session) => session.projectId === projectId) : [];
    return [{ projectId, project, pinned: pinned.includes(projectId), chats: own, terminal: open }];
  });
  const place = ({ projectId }: Group) => (pinned.includes(projectId) ? pinned.indexOf(projectId) : pinned.length);
  return {
    needsMe,
    meanwhile,
    kept,
    byClock,
    groups: groups.toSorted((one, other) => place(one) - place(other)),
    elsewhere: ordered.filter(({ projectId }) => !projects.some(({ id }) => id === projectId)),
  };
}

/** The groups over the projects, by a name that no project can have. */
const KEPT = ":kept";
export const CLOCK = ":clock";

/** In which project a chat stands, or over them. Those that only wait or are only news say nothing about where they belong. */
const layOf = ({ kept, byClock, groups }: Arranged) =>
  new Map([
    ...kept.map(({ id }): [string, string] => [id, KEPT]),
    ...byClock.map(({ id }): [string, string] => [id, CLOCK]),
    ...groups.flatMap(({ projectId, chats }) => chats.map(({ id }): [string, string] => [id, projectId])),
  ]);

/**
 * The same places as before, with what is new about each chat. For the time a pointer is over the list: a row must not
 * run from under it. What has gone is gone, and what has come finds its place later. Only a chat that has moved to another project,
 * was pinned or has got a time is there at once: nobody but the person does that, and there they look for it.
 */
export function inPlace(before: Arranged, now: Arranged): Arranged {
  const all = [...now.needsMe, ...now.meanwhile, ...now.kept, ...now.byClock, ...now.groups.flatMap(({ chats }) => chats)];
  const known = new Map(all.map((chat) => [chat.id, chat]));
  const fresh = (chats: Chat[]) => chats.flatMap(({ id }) => known.get(id) ?? []);
  const open = new Map(
    [...now.elsewhere, ...now.groups.flatMap(({ terminal }) => terminal)].map((session) => [keyOf(session), session]),
  );
  const freshOpen = (sessions: Session[]) => sessions.flatMap((session) => open.get(keyOf(session)) ?? []);
  const [lay, lies] = [layOf(before), layOf(now)];
  const moved = (chats: Chat[], place: string) => chats.filter(({ id }) => lay.has(id) && lay.get(id) !== place);
  const stayed = (chats: Chat[], place: string) => fresh(chats).filter(({ id }) => (lies.get(id) ?? place) === place);
  const stood = before.groups.flatMap((group) => {
    const same = now.groups.find(({ projectId }) => projectId === group.projectId);
    if (!same) return [];
    const own = stayed(group.chats, group.projectId).filter(({ projectId }) => projectId === group.projectId);
    return [{ ...same, chats: [...moved(same.chats, same.projectId), ...own], terminal: freshOpen(group.terminal) }];
  });
  const come = now.groups.filter(
    ({ projectId, chats }) => moved(chats, projectId).length > 0 && !stood.some((group) => group.projectId === projectId),
  );
  return {
    needsMe: fresh(before.needsMe),
    meanwhile: fresh(before.meanwhile),
    kept: [...stayed(before.kept, KEPT), ...moved(now.kept, KEPT)],
    byClock: [...moved(now.byClock, CLOCK), ...stayed(before.byClock, CLOCK)],
    groups: [...stood, ...come],
    elsewhere: freshOpen(before.elsewhere),
  };
}

const FEW = 5;

/**
 * The chats of a project that are seen before "show all" is pressed: the freshest, and further down those that must not
 * be missed. One single row is never hidden: the way to it would take as much room as the row itself.
 */
export function shownOf<T>(all: T[], important: (one: T) => boolean = () => false): T[] {
  const shown = all.filter((one, place) => place < FEW || important(one));
  return all.length - shown.length > 1 ? shown : all;
}

/** "needs": somebody waits for the person. "free": nobody is at work. "clock": something is repeated there. */
export type Activity = "needs" | "working" | "free" | "clock";

export interface Filters {
  /** Words of the title. */
  words?: string;
  projectId?: string;
  accountId?: string;
  activity?: Activity;
}

/** `byClock`: the chats where the clock speaks. */
export function filterChats(
  chats: Chat[],
  { words = "", projectId, accountId, activity }: Filters,
  byClock?: Pick<ReadonlyMap<string, unknown>, "has">,
): Chat[] {
  return chats.filter((chat) => {
    if (projectId && chat.projectId !== projectId) return false;
    if (accountId && !chat.members.some((member) => member.accountId === accountId)) return false;
    if (activity === "clock" ? !byClock?.has(chat.id) : activity && activityOf(chat) !== activity) return false;
    return matches(chat.title, words);
  });
}

function activityOf(chat: Chat): Exclude<Activity, "clock"> {
  if (waiting(chat).length > 0) return "needs";
  return working(chat).length > 0 ? "working" : "free";
}

const byName = (a: Project, b: Project) => a.name.localeCompare(b.name, locale);

/** The lately used first, then those without chats by name. */
export function lately(projects: Project[], chats: Chat[]): Project[] {
  const used = new Map<string, string>();
  for (const { projectId, updatedAt } of chats) {
    if (updatedAt > (used.get(projectId) ?? "")) used.set(projectId, updatedAt);
  }
  return projects.toSorted((a, b) => {
    const [one = "", other = ""] = [used.get(a.id), used.get(b.id)];
    return other.localeCompare(one) || byName(a, b);
  });
}

/** What a member is given in a form, before the Mac hears of it. */
export interface Settings {
  /** Without them it is as usual (mind/mind.ts). */
  model?: string;
  effort?: string;
  mode: Mode;
  /** The id of a role. */
  role?: string;
  /** The mode that the role has put aside: it is back when the role goes. */
  before?: Mode;
  /** The person has chosen the mode in this form, so no role changes it any more. */
  byHand?: boolean;
}

export interface Suggestion {
  projectId?: string;
  /** By account. */
  members: Record<string, Settings>;
  /** By account as well. */
  check?: Check;
}

interface Known {
  chats: Chat[];
  projects: Project[];
  accounts: Account[];
  roles: Role[];
  /** Whom the person takes most often, brought along from another Mac. */
  usual?: readonly Usual[];
}

/**
 * What a new chat begins with: the same project and subscriptions as last time, so the usual chat takes one press. `mode` is the one that all new
 * chats begin with. The model and its effort are the usual ones, and no other chat decides that.
 *
 * A crew in which one checks the others is an arrangement, and comes back as a whole. A part without that belongs to its
 * task: somebody who has planned once is not a planner for good.
 */
export function suggest({ chats, projects, accounts, roles, usual = [] }: Known, mode: Mode, wanted?: string): Suggestion {
  // What goes on on another Mac says nothing about whom to take here.
  const sorted = chats.filter((chat) => placeOf(chat) !== "trash" && !isElsewhere(chat.id)).toSorted(newestFirst);
  const exists = (projectId: string | undefined) => projects.some(({ id }) => id === projectId);
  const lastProject = sorted.find(({ projectId }) => exists(projectId))?.projectId;
  const onlyProject = projects.length === 1 ? projects[0]!.id : undefined;
  const projectId = exists(wanted) ? wanted : (lastProject ?? onlyProject);

  const ready = accounts.filter(({ status }) => status === "ready");
  const sameProject = sorted.find((chat) => chat.projectId === projectId);
  const last = sameProject ?? sorted[0];
  const crew = (last?.members ?? []).filter(({ accountId }) => ready.some(({ id }) => id === accountId));
  const by = crew.length > 1 && last?.check ? crew.find(({ id }) => id === last.check?.by) : undefined;
  const members: Suggestion["members"] = {};
  for (const { accountId, role } of crew) {
    const part = by && roles.find(({ id }) => id === role);
    members[accountId] = withRole({ mode }, part);
  }
  if (crew.length === 0 && ready.length === 1) members[ready[0]!.id] = { mode };
  // Before there is any chat here it is known from elsewhere whom the person takes most often.
  if (crew.length === 0 && ready.length > 1) {
    for (const { provider } of usual) {
      const account = ready.find((one) => one.provider === provider);
      if (account) members[account.id] = { mode };
    }
  }
  return { projectId, members, check: by && last?.check ? { by: by.accountId, rounds: last.check.rounds } : undefined };
}
