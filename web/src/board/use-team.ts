import { useMemo } from "react";
import { useMyTasks, useTeamBoard } from "@/project/shelf";
import { useWhose, whoseOf } from "@/project/whose";
import { useData } from "@/state/data";
import { setSettings, useSetting, words } from "@/state/settings";
import { choicesOf, NONE } from "./team";
import { useAllTasks } from "./use-board-tasks";

const CHOSEN = "teamBoard";
const read = words();

/** Which boards there are, the one that is looked at, and whose cards. `isWanted`: somebody looks at it now. */
export function useTeam(isWanted: boolean) {
  const chosen = useWhose();
  const wanted = useSetting(CHOSEN, read);
  const projects = useData((data) => data.projects);
  const chats = useData((data) => data.chats);
  const mine = useMyTasks(isWanted);
  const whose = chosen || whoseOf("", mine.value?.tasks ?? []);
  // Boards on which nothing is the person's are known from the projects that they work on.
  const { known, isLoading } = useAllTasks(projects, chats, undefined, isWanted && mine.value !== undefined && whose === "all");
  const choices = useMemo(() => {
    const boards = [...(mine.value?.boards ?? []), ...known.flatMap((one) => one.boards)];
    const found = choicesOf(boards, mine.value?.tasks ?? []);
    // Nobody needs a place for what stands on no board when there is nothing like that.
    return found.filter(({ title, mine: n, id }) => title !== undefined || n > 0 || whose === "all" || id === wanted || found.length === 1);
  }, [mine.value, known, whose, wanted]);
  const current = choices.find(({ id }) => id === wanted) ?? choices[0]!;
  // Without a sign-in nobody can say anything about any board.
  const canAsk = mine.value !== undefined && mine.value.lacks !== "program" && mine.value.lacks !== "login";
  // While the boards are still being found, what stands on none is not what one has come for.
  const isFound = current.id !== NONE || wanted === NONE || !isLoading;
  const shelf = useTeamBoard(current.id, whose, isWanted && canAsk && isFound);
  const choose = (id: string) => void setSettings({ [CHOSEN]: id });
  return { mine, whose, isChosen: chosen !== "", choices, current, choose, shelf };
}
