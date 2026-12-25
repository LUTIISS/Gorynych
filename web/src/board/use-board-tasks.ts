import { useMemo } from "react";
import type { Chat, Project, Task, Tasks } from "@/api/types";
import { lately, placeOf } from "@/lib/chats";
import { useWhileSeen } from "@/lib/hooks";
import { tasks as shelves, useMyTasks } from "@/project/shelf";
import { useWhose, type Whose, whoseOf } from "@/project/whose";
import { setSettings, unlessNo, useSetting } from "@/state/settings";
import { type About, aboutOf, untaken, withoutChat } from "./columns";

/** For everybody's tasks GitHub is asked about each project, so only about those that are being worked on. */
const MOST = 8;
const AGAIN = 3 * 60_000;

/** Whether the tasks of GitHub stand on the board of the chats. */
export const SHOWN = "boardTasks";
export const showTasks = (isShown: boolean) => void setSettings({ [SHOWN]: isShown });

export interface BoardTasks {
  /** Whose tasks are on the board. Missing until that is known. */
  whose?: Whose | "none";
  /** The person has said so, and it is not only what the board begins with. */
  isChosen: boolean;
  /** Those that no chat has taken yet. */
  cards: Task[];
  /** The tasks that a chat is about, by chat. */
  about: Map<string, About[]>;
  /** The last answer, or the one that something is wrong with. */
  said?: Tasks;
  isLoading: boolean;
}

const NOTHING: Task[] = [];

/** Nothing has come, and the person should know why. */
const isInTrouble = ({ problem, quiet, tasks }: Tasks) => problem !== undefined && !quiet && tasks.length === 0;

/** What is known about everybody's tasks in the projects that have chats here, or in the one that was chosen. */
export function useAllTasks(projects: Project[], chats: Chat[], projectId: string | undefined, isWanted: boolean) {
  const ids = useMemo(() => {
    if (!isWanted) return [];
    if (projectId) return [projectId];
    const used = new Set(chats.filter((chat) => placeOf(chat) === "chats").map((chat) => chat.projectId));
    return lately(projects.filter(({ id }) => used.has(id)), chats).slice(0, MOST).map(({ id }) => id);
  }, [projects, chats, projectId, isWanted]);
  useWhileSeen(() => ids.forEach((id) => void shelves.load(id)), AGAIN, ids.join(" "));
  const all = shelves.useAll();
  return useMemo(() => {
    const isAsking = (id: string) => all[id] === undefined || all[id].isLoading;
    return { known: ids.flatMap((id) => all[id]?.value ?? []), isLoading: ids.some(isAsking) };
  }, [ids, all]);
}

/**
 * Tasks for the board: those that are on the person, or everybody's in the projects that have chats here. `isWanted`: somebody
 * looks at it now.
 */
export function useBoardTasks(projects: Project[], chats: Chat[], projectId: string | undefined, isWanted: boolean): BoardTasks {
  const isShown = useSetting(SHOWN, unlessNo);
  const chosen = useWhose();
  const isChosen = !isShown || chosen !== "";
  const { value: mine, isLoading } = useMyTasks(isWanted && isShown && chosen !== "all");
  const whose = !isShown ? "none" : chosen || (mine && (isInTrouble(mine) ? "mine" : whoseOf("", mine.tasks)));
  const all = useAllTasks(projects, chats, projectId, isWanted && whose === "all");
  return useMemo(() => {
    if (whose === "mine") {
      const tasks = mine?.tasks ?? NOTHING;
      return { whose, isChosen, cards: withoutChat(tasks), about: aboutOf(tasks), said: mine, isLoading };
    }
    const { known } = all;
    const tasks = known.flatMap((one) => one.tasks);
    // A project without a repository is nothing to talk about here.
    const said = known.find(({ lacks }) => lacks !== undefined) ?? known[0];
    return { whose, isChosen, cards: untaken(tasks), about: aboutOf(tasks), said, isLoading: all.isLoading };
  }, [whose, isChosen, mine, isLoading, all]);
}
