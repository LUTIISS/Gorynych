import { useMemo } from "react";
import type { Chat, Project, Task } from "@/api/types";
import { lately, placeOf } from "@/lib/chats";
import { useWhileSeen } from "@/lib/hooks";
import { tasks as shelves } from "@/project/shelf";
import { numbersOf, type TaskCard, untaken } from "./columns";

/** GitHub is asked about each of them, so only about those that are being worked on. */
const MOST = 8;
const AGAIN = 3 * 60_000;

/** Tasks of the projects that have chats here, the lately used first, or of the one that was chosen. */
export function useBoardTasks(projects: Project[], chats: Chat[], projectId: string | undefined, wanted: boolean) {
  const ids = useMemo(() => {
    if (!wanted) return [];
    if (projectId) return [projectId];
    const used = new Set(chats.filter((chat) => placeOf(chat) === "chats").map((chat) => chat.projectId));
    return lately(projects.filter(({ id }) => used.has(id)), chats).slice(0, MOST).map(({ id }) => id);
  }, [projects, chats, projectId, wanted]);
  useWhileSeen(() => ids.forEach((id) => void shelves.load(id)), AGAIN, ids.join(" "));
  const all = shelves.useAll();
  return useMemo(() => {
    const known = ids.map((id): [string, Task[]] => [id, all[id]?.value?.tasks ?? []]);
    const cards: TaskCard[] = known.flatMap(([id, tasks]) => untaken(id, tasks));
    return { cards, numbers: numbersOf(known.flatMap(([, tasks]) => tasks)) };
  }, [ids, all]);
}
