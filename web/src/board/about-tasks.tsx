import { type FilterGroup, pick } from "@/components/filters";
import { Button } from "@/components/ui/button";
import { useSlow } from "@/lib/use-slow";
import { Trouble } from "@/project/trouble";
import { chooseWhose, type Whose } from "@/project/whose";
import { setSettings, unlessNo, useSetting } from "@/state/settings";
import { text } from "@/text";
import { type BoardTasks, showTasks } from "./use-board-tasks";

const everyWhose = ["mine", "all", "none"] as const;

/** Whose tasks stand on the board. What it begins with needs no word beside the field, and what the person has chosen instead does. */
export function pickTasks({ whose, isChosen }: BoardTasks): FilterGroup {
  const press = (id: Whose | "none") => {
    // Whose they were before stays known while they are out of sight.
    if (id === "none") return showTasks(whose === "none");
    if (whose === "none") showTasks(true);
    chooseWhose(id === "all" && whose === "all" ? "mine" : id);
  };
  const chips = { mine: undefined, all: isChosen ? text.board.allTasks : undefined, none: text.board.noTasks };
  return {
    label: text.board.tasks,
    isOne: true,
    options: everyWhose.map((id) => ({
      id,
      label: text.board.whose[id],
      on: whose === id,
      press: () => press(id),
      chip: whose === id ? chips[id] : undefined,
    })),
  };
}

/** The same for the board of a team, which is about nothing but tasks. */
export function pickWhose(whose: Whose, isChosen: boolean): FilterGroup {
  const press = (id: Whose) => chooseWhose(id === "all" && whose === "all" ? "mine" : id);
  return {
    label: text.board.tasks,
    isOne: true,
    options: (["mine", "all"] as const).map((id) => ({
      id,
      label: text.board.whose[id],
      on: whose === id,
      press: () => press(id),
      chip: whose === id && id === "all" && isChosen ? text.board.allTasks : undefined,
    })),
  };
}

type Change = (id: string | undefined) => void;
const byName = (names: string[]) => names.map((name) => ({ id: name, label: name }));

/** Whom a card of the team is on. */
export const pickPerson = (people: string[], chosen: string | undefined, onChange: Change) =>
  pick(text.team.person, chosen, byName(people), onChange);

export const pickRepository = (repositories: string[], chosen: string | undefined, onChange: Change) =>
  pick(text.team.repository, chosen, byName(repositories), onChange);

const REMINDED = "boardsReminder";

/** After the tasks: that they are on their way, that something is missing, or that there are none. */
export function AboutTasks({ tasks: { whose, cards, said, isLoading } }: { tasks: BoardTasks }) {
  const isSlow = useSlow(isLoading && said === undefined);
  const isReminded = useSetting(REMINDED, unlessNo);
  if (isSlow) {
    return (
      <p role="status" className="px-1.5 py-2 text-small text-muted-foreground">
        {text.board.asking}
      </p>
    );
  }
  // Not everybody keeps their tasks on a board, and nobody can know that without looking.
  const isBlind = said?.lacks === "boards";
  if (said?.problem && !said.quiet && (isBlind ? isReminded : said.lacks || whose === "mine")) {
    return (
      <Trouble said={said} className="px-1.5 py-2">
        {isBlind ? (
          <Button
            variant="ghost"
            size="compact"
            onClick={() => void setSettings({ [REMINDED]: false })}
            className="-ms-1.5 px-2 font-normal text-muted-foreground"
          >
            {text.tasks.forgetIt}
          </Button>
        ) : null}
      </Trouble>
    );
  }
  if (whose !== "mine" || cards.length > 0 || said === undefined) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-1 px-1.5 text-small text-muted-foreground">
      {text.tasks.noneOfMine}
      <Button variant="ghost" size="compact" onClick={() => chooseWhose("all")} className="px-2 font-normal">
        {text.tasks.showAll}
      </Button>
    </div>
  );
}
