import { readMyTasks, readNotes, readTasks, readTaskText, readTeamBoard, readTrees } from "@/api/calls";
import { useWhileSeen } from "@/lib/hooks";
import { working } from "@/lib/chats";
import type { Project, Task, Tasks, TeamBoard, TeamCard, TeamViewName } from "@/api/types";
import { useContextOf } from "@/context/shelf";
import { useData } from "@/state/data";
import { createShelves, newest, type Shelves } from "@/state/shelves";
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

export function useTasks(projectId: string, wanted = true) {
  useWhileSeen(() => wanted && void tasks.load(projectId), MINUTE, `${projectId} ${wanted}`);
  return useShelf(tasks, projectId, wanted);
}

/** By the board and by whose cards are wanted. */
const teamBoards = createShelves((key, anew) => {
  const [board, whose, view] = key.split(" ");
  return readTeamBoard(board!, view ?? "", whose === "all", anew);
}, MINUTE);

/** `view`: another one than the first of the team. */
export function useTeamBoard(board: string, whose: Whose, wanted: boolean, view = "") {
  const key = [board, whose, view].join(" ").trimEnd();
  useWhileSeen(() => wanted && void teamBoards.load(key), MINUTE, `${key} ${wanted}`);
  return useShelf(teamBoards, key, wanted);
}

/** The ways of the team to look at a board. Every answer about it names them all, and the team may have changed them since the first. */
export function useTeamViews(board: string): TeamViewName[] {
  const answers = Object.entries(teamBoards.useAll()).filter(([key]) => key.startsWith(`${board} `));
  return newest(answers.map(([, shelf]) => shelf))?.views ?? [];
}

/** Is seen at once, before the team has it. A view may make its columns of something else, and knows nothing about this one then. */
export function putTeamCard(board: string, card: string, column: string | undefined) {
  const put = (one: TeamCard) => (one.id === card ? { ...one, column } : one);
  const isKnown = ({ columns }: TeamBoard) => column === undefined || columns.some(({ id }) => id === column);
  for (const key of teamBoards.keys()) {
    if (!key.startsWith(`${board} `)) continue;
    teamBoards.change(key, (value) => (isKnown(value) ? { ...value, cards: value.cards.map(put) } : value));
  }
}

/** After a card was moved the statuses of the tasks are others as well. */
export const askAboutMine = () => mine.load(ALL_OF_THEM, true);

/** Is seen at once in every list, on every board and in the task itself. */
export function putPerson(url: string, me: string, isTheirs: boolean) {
  const put = (task: Task): Task => {
    if (task.url !== url) return task;
    const others = task.assignees.filter((login) => login !== me);
    // A pull request stays the one of the person who has opened it.
    return { ...task, assignees: isTheirs ? [...others, me] : others, mine: isTheirs || (task.kind === "pull" && task.mine) };
  };
  const inList = (value: Tasks) => ({ ...value, tasks: value.tasks.map(put) });
  for (const key of mine.keys()) mine.change(key, inList);
  for (const key of tasks.keys()) tasks.change(key, inList);
  for (const key of teamBoards.keys()) {
    teamBoards.change(key, (value) => ({ ...value, cards: value.cards.map((card) => (card.task ? { ...card, task: put(card.task) } : card)) }));
  }
  for (const key of texts.keys()) texts.change(key, (value) => ({ ...value, task: put(value.task) }));
}

/** Tasks with everything that is written in them, by their addresses on the web. */
const texts = createShelves(readTaskText, MINUTE);

export function useTaskText(url: string, wanted = true) {
  useWhileSeen(() => wanted && void texts.load(url), MINUTE, `${url} ${wanted}`);
  return useShelf(texts, url, wanted);
}

/** What the lists and the boards have said already about a task and about who the person is, so that nobody has to wait for that. */
export function useKnownTask(url: string): { task?: Task; me?: string } {
  const lists = [mine.useAll(), tasks.useAll()].flatMap((all) => Object.values(all).flatMap(({ value }) => value ?? []));
  const cards = Object.values(teamBoards.useAll()).flatMap(({ value }) => value?.cards ?? []);
  const known = [...lists.flatMap((one) => one.tasks), ...cards.flatMap(({ task }) => task ?? [])];
  return { task: known.find((task) => task.url === url), me: lists.find(({ me }) => me)?.me };
}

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
