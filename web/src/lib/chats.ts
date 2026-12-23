import type { Account, Chat, Member, Mode, Project } from "@/api/types";

export interface Group {
  projectId: string;
  /** Missing when the project has been removed from the list and its chats have stayed. */
  project?: Project;
  chats: Chat[];
}

export interface Arranged {
  /** Someone in the chat waits for the person. Such a chat is shown here and nowhere else. */
  needsMe: Chat[];
  groups: Group[];
  archived: Chat[];
}

const newestFirst = (a: Chat, b: Chat) => b.updatedAt.localeCompare(a.updatedAt);

export const waiting = ({ members }: Chat): Member[] => members.filter(({ state }) => state === "waiting");
export const working = ({ members }: Chat): Member[] =>
  members.filter(({ state }) => state === "working" || state === "starting");

export function arrange(chats: Chat[], projects: Project[]): Arranged {
  const sorted = chats.toSorted(newestFirst);
  const needsMe = sorted.filter((chat) => waiting(chat).length > 0);
  const rest = sorted.filter((chat) => waiting(chat).length === 0);
  const groups = new Map<string, Group>();
  for (const chat of rest) {
    if (chat.archived) continue;
    const { projectId } = chat;
    const group = groups.get(projectId) ?? { projectId, project: projects.find(({ id }) => id === projectId), chats: [] };
    group.chats.push(chat);
    groups.set(projectId, group);
  }
  return { needsMe, groups: [...groups.values()], archived: rest.filter(({ archived }) => archived) };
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
  const sorted = chats.toSorted(newestFirst);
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
