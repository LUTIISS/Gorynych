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

/** A task of GitHub that no chat has taken yet. */
export interface TaskCard {
  projectId: string;
  task: Task;
}

export interface Cards {
  chats: Record<Column, Chat[]>;
  /** Stand in the queue, after the chats. */
  tasks: TaskCard[];
}

export interface BoardFilters {
  words?: string;
  projectId?: string;
  accountId?: string;
}

/** The archive and the trash are no part of the board, unless somebody there waits for the person. */
export function cardsOf(chats: Chat[], tasks: TaskCard[], { words = "", projectId, accountId }: BoardFilters): Cards {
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
    .filter((card) => !accountId && (!projectId || card.projectId === projectId))
    .filter(({ task }) => matches(`#${task.number} ${task.title} ${task.labels.join(" ")}`, words));
  const sortedTasks = byWorth(open.map(({ task }) => task));
  return { chats: found, tasks: sortedTasks.flatMap((task) => open.find((card) => card.task === task) ?? []) };
}

export const sizeOf = ({ chats, tasks }: Cards, column: Column) =>
  chats[column].length + (column === "queue" ? tasks.length : 0);

/**
 * Tasks that nobody has begun: an issue without a chat, and without a pull request that says that somebody is at it. A
 * pull request is work already, and has its place on the page of its project.
 */
export function untaken(projectId: string, tasks: Task[]): TaskCard[] {
  return tasks
    .filter((task) => task.kind === "issue" && task.chats.length === 0 && task.with.length === 0)
    .map((task) => ({ projectId, task }));
}

/** The numbers of the tasks that a chat is about, by chat. */
export function numbersOf(tasks: Task[]): Map<string, number[]> {
  const numbers = new Map<string, number[]>();
  for (const { number, chats } of tasks) {
    for (const id of chats) numbers.set(id, [...(numbers.get(id) ?? []), number]);
  }
  return numbers;
}
