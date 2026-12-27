import { useMemo } from "react";
import type { Chat, HistoryStep, Task } from "@/api/types";
import { usePlace } from "@/overview/context";
import { useTasks, useTrees } from "@/project/shelf";
import { ownOf } from "@/project/tree-line";
import { useData } from "@/state/data";
import { isLoose, rowsOf, type Sign, signsOf } from "./rows";
import { useHistory } from "./shelf";

const NONE: never[] = [];

/** The commits of a project as rows with everything that is said beside them. */
export function useRows({ everybody = false, asksForPulls = false } = {}) {
  const { project } = usePlace();
  const history = useHistory(project.id, everybody);
  const trees = useTrees(project.id).value ?? NONE;
  // Where there is no room for them GitHub is not asked, and only what is known already is seen.
  const tasks = useTasks(project.id, asksForPulls).value?.tasks;
  const chats = useData((data) => data.chats);
  const own = ownOf(trees, project);
  const { value } = history;
  const rows = useMemo(() => (value ? rowsOf(value, trees, own) : NONE), [value, trees, own]);
  const signs = useMemo(() => {
    const pulls = tasks?.filter(({ kind }) => kind === "pull") ?? (NONE as Task[]);
    const known = { trees, pulls, own, trunk: value?.trunk };
    return new Map(rows.flatMap(({ step }): [string, Sign[]][] => (isLoose(step) ? [] : [[step.hash, signsOf(step, known)]])));
  }, [rows, trees, tasks, own, value?.trunk]);
  const byId = useMemo(() => new Map(chats.map((chat): [string, Chat] => [chat.id, chat])), [chats]);
  const chatOf = ({ chatId }: HistoryStep) => (chatId === undefined ? undefined : byId.get(chatId));
  return { ...history, rows, signsOf: ({ hash }: HistoryStep) => signs.get(hash) ?? NONE, chatOf, own: own?.path };
}
