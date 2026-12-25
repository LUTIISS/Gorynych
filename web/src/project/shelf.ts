import { readMyTasks, readTeamBoard, readNotes, readTasks, readTrees } from "@/api/calls";
import { useWhileSeen } from "@/lib/hooks";
import { working } from "@/lib/chats";
import type { Project, TeamCard } from "@/api/types";
import { useContextOf } from "@/context/shelf";
import { useData } from "@/state/data";
import { createShelves, type Shelves } from "@/state/shelves";
import type { Whose } from "./whose";

const MINUTE = 60_000;

export const trees = createShelves((projectId) => readTrees(projectId), MINUTE / 2);
/** The Mac itself asks GitHub again only after this long (crates/core/src/tasks.rs). */
export const tasks = createShelves(readTasks, 3 * MINUTE);
/** Those that are on the person, in one place for all projects. */
const mine = createShelves((_, anew) => readMyTasks(anew), MINUTE);
const ALL_OF_THEM = "mine";
/** The newest ones. What is looked for is asked for by the field. */
export const notes = createShelves((projectId) => readNotes(projectId), 2 * MINUTE);

/** What there is, together with a way to ask for it again. */
function useShelf<T>(shelves: Shelves<T>, projectId: string, wanted = true) {
  return { ...shelves.useOne(projectId, wanted), again: () => void shelves.load(projectId, true) };
}

export function useTasks(projectId: string) {
  useWhileSeen(() => void tasks.load(projectId), MINUTE, projectId);
  return useShelf(tasks, projectId);
}

/** By the board and by whose cards are wanted. */
const teamBoards = createShelves((key, anew) => {
  const [board, whose] = key.split(" ");
  return readTeamBoard(board!, whose === "all", anew);
}, MINUTE);
const boardKey = (board: string, whose: Whose) => `${board} ${whose}`;

export function useTeamBoard(board: string, whose: Whose, wanted: boolean) {
  const key = boardKey(board, whose);
  useWhileSeen(() => wanted && void teamBoards.load(key), MINUTE, `${key} ${wanted}`);
  return useShelf(teamBoards, key, wanted);
}

/** Is seen at once, before the team has it. */
export function putTeamCard(board: string, card: string, column: string | undefined) {
  const put = (one: TeamCard) => (one.id === card ? { ...one, column } : one);
  for (const whose of ["mine", "all"] as const) {
    teamBoards.change(boardKey(board, whose), (value) => ({ ...value, cards: value.cards.map(put) }));
  }
}

/** After a card was moved the statuses of the tasks are others as well. */
export const askAboutMine = () => mine.load(ALL_OF_THEM, true);

export function useMyTasks(wanted: boolean) {
  useWhileSeen(() => wanted && void mine.load(ALL_OF_THEM), MINUTE, `${wanted}`);
  return useShelf(mine, ALL_OF_THEM, wanted);
}

/** Also at once when another folder has been connected. */
export function useNotes(project: Project) {
  const known = useContextOf(project);
  const isConnected = known.length > 0;
  useWhileSeen(() => isConnected && void notes.load(project.id, true), 2 * MINUTE, `${project.id} ${known.join(" ")}`);
  return useShelf(notes, project.id);
}

/** Also at once when somebody in the project has begun or ended: that is when files change. */
export function useTrees(projectId: string) {
  const atWork = useData((data) =>
    data.chats.filter((chat) => chat.projectId === projectId && working(chat).length > 0).length,
  );
  useWhileSeen(() => void trees.load(projectId, true), MINUTE / 2, `${projectId} ${atWork}`);
  return useShelf(trees, projectId);
}
