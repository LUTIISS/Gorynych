import type { Board, Task, TeamBoard, TeamCard } from "@/api/types";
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

export const titleOfCard = ({ task, note }: Pick<TeamCard, "task" | "note">) => task?.title ?? note ?? "";

export interface Lane {
  id: string;
  /** Missing for the cards that stand in no column. */
  name?: string;
  color?: string;
  cards: TeamCard[];
}

/** The columns of the team from left to right. What was put into none comes first, and only where there is something. */
export function lanesOf({ id, columns, cards }: TeamBoard, words = ""): Lane[] {
  const known = new Set(columns.map((column) => column.id));
  // On a board of its own the team has decided what stands there. Without one an issue and its pull request are one work.
  const kept = id === NONE ? new Set(withoutTwins(cards.flatMap(({ task }) => task ?? []))) : undefined;
  const shown = cards
    .filter(({ task }) => !kept || (task && kept.has(task)))
    .filter(({ task, note }) => matches(task ? wordsOf(task) : (note ?? ""), words));
  const lanes = columns.map((column): Lane => ({ ...column, cards: shown.filter((card) => card.column === column.id) }));
  const rest = shown.filter(({ column }) => column === undefined || !known.has(column));
  return rest.length > 0 ? [{ id: NOWHERE, cards: rest }, ...lanes] : lanes;
}
