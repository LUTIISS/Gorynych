import { useMemo } from "react";
import type { Chat, Project, Task, Tasks } from "@/api/types";
import { lately, placeOf } from "@/lib/chats";
import { useWhileSeen } from "@/lib/hooks";
import { tasks as shelves, useMyTasks } from "@/project/shelf";
import { useWhose, type Whose, whoseOf } from "@/project/whose";
import { setSettings, unlessNo, useSetting } from "@/state/settings";
import { aboutOf, untaken, withoutChat } from "./columns";

/** For everybody's tasks GitHub is asked about each project, so only about those that are being worked on. */
const MOST = 8;
const AGAIN = 3 * 60_000;

const SHOWN = "boardTasks";
export const showTasks = (isShown: boolean) => void setSettings({ [SHOWN]: isShown });

export interface BoardTasks {
  /** Whose tasks are on the board. Missing until that is known. */
  whose?: Whose | "none";
  /** The person has said so, and it is not only what the board begins with. */
  isChosen: boolean;
  /** Those that no chat has taken yet. */
  cards: Task[];
  /** The tasks that a chat is about, by chat. */
  about: Map<string, Task[]>;
  /** The last answer, or the one that something is wrong with. */
  said?: Tasks;
  isLoading: boolean;
}

const NOTHING: Task[] = [];

/** Tasks for the board: those that are on the person, or everybody's in the projects that have chats here. */
export function useBoardTasks(projects: Project[], chats: Chat[], projectId: string | undefined): BoardTasks {
  const isShown = useSetting(SHOWN, unlessNo);
  const chosen = useWhose();
  const isChosen = !isShown || chosen !== "";
  const { value: mine, isLoading } = useMyTasks(isShown && chosen !== "all");
  const whose = !isShown ? "none" : chosen || (mine && (mine.problem && mine.tasks.length === 0 ? "mine" : whoseOf("", mine.tasks)));
  const ids = useMemo(() => {
    if (whose !== "all") return [];
    if (projectId) return [projectId];
    const used = new Set(chats.filter((chat) => placeOf(chat) === "chats").map((chat) => chat.projectId));
    return lately(projects.filter(({ id }) => used.has(id)), chats).slice(0, MOST).map(({ id }) => id);
  }, [projects, chats, projectId, whose]);
  useWhileSeen(() => ids.forEach((id) => void shelves.load(id)), AGAIN, ids.join(" "));
  const all = shelves.useAll();
  return useMemo(() => {
    if (whose === "mine") {
      const tasks = mine?.tasks ?? NOTHING;
      return { whose, isChosen, cards: withoutChat(tasks), about: aboutOf(tasks), said: mine, isLoading };
    }
    const known = ids.flatMap((id) => all[id]?.value ?? []);
    const tasks = known.flatMap((one) => one.tasks);
    // A project without a repository is nothing to talk about here.
    const said = known.find(({ lacks }) => lacks !== undefined) ?? known[0];
    const isAsking = ids.some((id) => all[id]?.isLoading);
    return { whose, isChosen, cards: untaken(tasks), about: aboutOf(tasks), said, isLoading: isAsking };
  }, [whose, isChosen, mine, isLoading, ids, all]);
}
