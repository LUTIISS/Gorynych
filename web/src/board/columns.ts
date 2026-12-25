import type { Chat, Task } from "@/api/types";
import { checking, newestFirst, placeOf, waiting, working } from "@/lib/chats";
import { matches } from "@/lib/words";
import { byWorth } from "@/project/tasks";

/** From left to right: what waits, what goes on, what needs the person, what is to be looked at, what is over. */
export const columns = ["queue", "work", "needs", "review", "done"] as const;
export type Column = (typeof columns)[number];

/** Where the person can put a chat. The other columns belong to what goes on in it. */
export type Stage = Extract<Column, "queue" | "done">;

/**
 * What is kept in `Chat.stage`: the column and the moment, "done 2026-12-24T09:12:33.123Z". Whatever happens in the chat
 * after that moment ends it, and nobody has to take it back: a message, the clock, another device, with no page open.
 */
export function stageWords(stage: Stage, { updatedAt }: Chat, now = new Date()): string {
  const moment = now.toISOString();
  // The clock of this device may be a little behind the one of the Mac.
  return `${stage} ${updatedAt > moment ? updatedAt : moment}`;
}

export function stageOf({ stage, updatedAt }: Chat): Stage | undefined {
  const [, column, moment] = /^(queue|done) (\S+)$/.exec(stage ?? "") ?? [];
  if (!column || !moment || Date.parse(updatedAt) > Date.parse(moment)) return undefined;
  return column as Stage;
}

/**
 * A chat finds its column by itself. What goes on comes before what the person has said, and a chat at rest is where it
 * was put, or: with news to be looked at, seen and over, or not begun and not ended well, which is still to be done.
 */
export function columnOf(chat: Chat): Column {
  if (waiting(chat).length > 0) return "needs";
  if (working(chat).length > 0) return checking(chat) ? "review" : "work";
  const stage = stageOf(chat);
  if (stage) return stage;
  if (chat.unread) return "review";
  return chat.outcome === "done" ? "done" : "queue";
}

/** Nobody is at it, so the person may say where it belongs. */
export const canMove = (chat: Chat) => waiting(chat).length === 0 && working(chat).length === 0;

export interface Cards {
  chats: Record<Column, Chat[]>;
  /** Tasks that no chat has taken yet. They stand in the queue, after the chats. */
  tasks: Task[];
}

export interface BoardFilters {
  words?: string;
  projectId?: string;
  accountId?: string;
}

/** The archive and the trash are no part of the board, unless somebody there waits for the person. */
export function cardsOf(chats: Chat[], tasks: Task[], { words = "", projectId, accountId }: BoardFilters): Cards {
  const sorted = chats
    .filter((chat) => placeOf(chat) === "chats" || (placeOf(chat) === "archive" && waiting(chat).length > 0))
    .filter((chat) => !projectId || chat.projectId === projectId)
    .filter((chat) => !accountId || chat.members.some((member) => member.accountId === accountId))
    .filter((chat) => matches(chat.title, words))
    .toSorted(newestFirst);
  const found: Record<Column, Chat[]> = { queue: [], work: [], needs: [], review: [], done: [] };
  for (const chat of sorted) found[columnOf(chat)].push(chat);
  const open = tasks
    // A subscription takes no task before there is a chat.
    .filter((task) => !accountId && (!projectId || task.projectId === projectId))
    .filter((task) => matches(wordsOf(task), words));
  return { chats: found, tasks: byWorth(open) };
}

/** What a task is found by. */
export const wordsOf = ({ number, title, labels, stands, repository, assignees }: Task) =>
  [`#${number}`, title, ...labels, ...stands.map(({ column }) => column), repository, ...assignees].join(" ");

export const sizeOf = ({ chats, tasks }: Cards, column: Column) =>
  chats[column].length + (column === "queue" ? tasks.length : 0);

/**
 * Of everybody's tasks those that nobody has begun: an issue without a chat, and without a pull request that says that
 * somebody is at it. A pull request is work already, and has its place on the page of its project.
 */
export const untaken = (tasks: Task[]) =>
  tasks.filter(({ kind, chats, with: others }) => kind === "issue" && chats.length === 0 && others.length === 0);

/**
 * Of the person's own tasks all that have no chat yet, also those that are being worked on. An issue and the pull request
 * that closes it are one work, and the issue stands for it: that is the one with a place on the board of the team. Whoever
 * waits for a review is always seen.
 */
export const withoutChat = (tasks: Task[]) => withoutTwins(tasks).filter(({ chats }) => chats.length === 0);

export function withoutTwins(tasks: Task[]): Task[] {
  const issues = new Set(tasks.filter(({ kind }) => kind === "issue").map(({ repository, number }) => `${repository} ${number}`));
  const isTwin = ({ kind, asked, repository, with: others }: Task) =>
    kind === "pull" && !asked && others.some((number) => issues.has(`${repository} ${number}`));
  return tasks.filter((task) => !isTwin(task));
}

/** What a chat is about on GitHub. */
export interface About {
  task: Task;
  /** What has come of it: the task itself, or the one that closes the issue. */
  pull?: Task;
}

/** By chat. Of an issue and the pull request that closes it the issue is named, and the pull request says how far it is. */
export function aboutOf(tasks: Task[]): Map<string, About[]> {
  const about = new Map<string, Task[]>();
  for (const task of tasks) {
    for (const id of task.chats) about.set(id, [...(about.get(id) ?? []), task]);
  }
  const closes = (issue: Task) => ({ kind, repository, with: others }: Task) =>
    kind === "pull" && repository === issue.repository && others.includes(issue.number);
  const pullOf = (task: Task) => (task.kind === "pull" ? task : byWorth(tasks.filter(closes(task)))[0]);
  return new Map([...about].map(([id, all]) => [id, withoutTwins(all).map((task) => ({ task, pull: pullOf(task) }))]));
}
