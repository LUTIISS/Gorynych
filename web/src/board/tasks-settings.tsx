import { SHOWN, showTasks } from "@/board/use-board-tasks";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { useWhose, type Whose } from "@/project/whose";
import { Card, Line, Setting } from "@/settings/parts";
import { setSettings, unlessNo, useSetting, yes } from "@/state/settings";
import { COPIES } from "@/task/where";
import { text } from "@/text";

/** Until somebody has said it, their own tasks come first wherever there are any. */
const everyWhose = ["", "mine", "all"] as const satisfies readonly (Whose | "")[];

/** What is shown of the tasks on GitHub, for the page of the settings. */
export function TasksSettings() {
  const words = text.setup;
  const isShown = useSetting(SHOWN, unlessNo);
  const moves = useSetting("movesCards", yes);
  const copies = useSetting(COPIES, yes);
  const whose = useWhose();
  return (
    <>
      <p className="text-small text-pretty text-muted-foreground">{words.tasksLead}</p>
      <Card>
        <Line id="board" className="px-4 py-1.5">
          <Switch label={words.lines.tasksOnBoard} hint={words.tasksOnBoardHint} on={isShown} onChange={showTasks} />
        </Line>
        <Setting id="whose" label={text.tasks.whose}>
          <Segmented
            label={text.tasks.whose}
            value={whose}
            options={everyWhose.map((value) => ({ value, label: words.whose[value || "usual"] }))}
            onChange={(value) => void setSettings({ tasksOf: value || null })}
          />
        </Setting>
        <Line id="copies" className="px-4 py-1.5">
          <Switch label={text.trees.always} hint={words.copiesHint} on={copies} onChange={(on) => void setSettings({ [COPIES]: on || null })} />
        </Line>
        <Line id="moves" className="px-4 py-1.5">
          <Switch label={words.lines.movesCards} hint={words.movesHint} on={moves} onChange={(on) => void setSettings({ movesCards: on || null })} />
        </Line>
      </Card>
    </>
  );
}
