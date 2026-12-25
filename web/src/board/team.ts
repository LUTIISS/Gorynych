import type { Board, Stand, Task, TeamBoard, TeamCard, TeamColumn } from "@/api/types";
import { matches } from "@/lib/words";
import { isMine } from "@/project/whose";
import { withoutTwins, wordsOf } from "./columns";

/** The two ways to look at the board: the chats, or the tasks as the team sees them. */
export type View = "chats" | "team";

/** The id of the board with everything that stands on none (crates/core/src/boards.rs). */
export const NONE = "none";
/** The column of cards that the team has put into none. */
export const NOWHERE = "nowhere";

export interface Choice {
  id: string;
  /** Missing for what stands on no board. */
  title?: string;
  url?: string;
  /** How many open tasks of the person stand there. */
  mine: number;
}

/** The boards to choose from: first the one with the most tasks of the person, and last what stands on none. */
export function choicesOf(boards: Board[], tasks: Task[]): Choice[] {
  const mine = withoutTwins(tasks.filter(isMine));
  const on = (id: string) => mine.filter(({ stands }) => stands.some(({ board }) => board === id)).length;
  const known = [...new Map(boards.map((board) => [board.id, board])).values()];
  const sorted = known
    .map(({ id, title, url }) => ({ id, title, url, mine: on(id) }))
    .toSorted((a, b) => b.mine - a.mine || a.title.localeCompare(b.title));
  return [...sorted, { id: NONE, mine: mine.filter(({ stands }) => stands.length === 0).length }];
}

/** Teams call the column of what is being done by one of these names, and some have none like that. */
const DOING = /\b(in progress|doing|in development|wip)\b|в работе|в процессе|делаем/i;

/** The column that a card goes to when somebody begins with its task. Missing when it is there already, or past it. */
export function doingAfter(columns: TeamColumn[], from: string | undefined): TeamColumn | undefined {
  const doing = columns.findIndex(({ name }) => DOING.test(name));
  return doing > columns.findIndex(({ id }) => id === from) ? columns[doing] : undefined;
}

/** The card of a task as the board has it, or as the task itself says it when the board shows only some of them. */
export const cardOf = ({ columns, cards }: TeamBoard, stand: Stand, task: Task): TeamCard =>
  cards.find(({ id }) => id === stand.card) ?? { id: stand.card, column: columns.find(({ name }) => name === stand.column)?.id, task };

export const titleOfCard = ({ task, note }: Pick<TeamCard, "task" | "note">) => task?.title ?? note ?? "";

export interface Lane {
  id: string;
  /** Missing for the cards that stand in no column. */
  name?: string;
  color?: string;
  cards: TeamCard[];
}

export interface TeamFilters {
  words?: string;
  /** Who it is on. */
  person?: string;
  repository?: string;
}

/** Whom the cards of a board are on, and which repositories they are from: what there is to choose from. */
export function peopleOn(board: TeamBoard | undefined): string[] {
  return named(board, ({ assignees }) => assignees);
}
export function repositoriesOn(board: TeamBoard | undefined): string[] {
  return named(board, ({ repository }) => [repository]);
}
const named = (board: TeamBoard | undefined, read: (task: Task) => string[]) =>
  [...new Set(board?.cards.flatMap(({ task }) => (task ? read(task) : [])))].toSorted((a, b) => a.localeCompare(b));

/** The columns of the team from left to right. What was put into none comes first, and only where there is something. */
export function lanesOf({ id, columns, cards }: TeamBoard, { words = "", person, repository }: TeamFilters = {}): Lane[] {
  const known = new Set(columns.map((column) => column.id));
  // On a board of its own the team has decided what stands there. Without one an issue and its pull request are one work.
  const kept = id === NONE ? new Set(withoutTwins(cards.flatMap(({ task }) => task ?? []))) : undefined;
  const shown = cards
    .filter(({ task }) => !kept || (task && kept.has(task)))
    .filter(({ task }) => (!person || task?.assignees.includes(person)) && (!repository || task?.repository === repository))
    .filter(({ task, note }) => matches(task ? wordsOf(task) : (note ?? ""), words));
  const lanes = columns.map((column): Lane => ({ ...column, cards: shown.filter((card) => card.column === column.id) }));
  const rest = shown.filter(({ column }) => column === undefined || !known.has(column));
  return rest.length > 0 ? [{ id: NOWHERE, cards: rest }, ...lanes] : lanes;
}
