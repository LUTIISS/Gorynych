import { useMemo } from "react";
import type { Task } from "@/api/types";
import { oneOf, setSettings, useSetting } from "@/state/settings";

export type Whose = "mine" | "all";

/** Empty until the person has said it. */
const read = oneOf<Whose | "">(["mine", "all", ""], "");

/** Whose tasks the person wants to see, on every device and everywhere in the app. */
export const useWhose = () => useSetting("tasksOf", read);
export const chooseWhose = (whose: Whose) => void setSettings({ tasksOf: whose });

/** It is on the person, or somebody waits for their review. */
export const isMine = ({ mine, asked }: Task) => Boolean(mine || asked);

/** Until the person has said it, their own ones come first wherever there are any. */
export const whoseOf = (chosen: Whose | "", tasks: Task[]): Whose => chosen || (tasks.some(isMine) ? "mine" : "all");

/** Of the tasks of a project those that the person wants to see. */
export function useShown(tasks: Task[]): { whose: Whose; shown: Task[] } {
  const whose = whoseOf(useWhose(), tasks);
  const shown = useMemo(() => (whose === "mine" ? tasks.filter(isMine) : tasks), [whose, tasks]);
  return { whose, shown };
}
