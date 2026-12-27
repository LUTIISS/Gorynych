import { Check, CircleSlash } from "lucide-react";
import type { Project, Task } from "@/api/types";
import { Marked } from "@/components/marked";
import { Picker, PickList } from "@/components/picker";
import { cn } from "@/lib/cn";
import { marksOf } from "@/lib/words";
import { wordsOf } from "@/board/columns";
import { PullSign, TaskIcon } from "@/project/task-line";
import { StandSigns } from "@/project/stands";
import { useTasks } from "@/project/shelf";
import { byWorth, withoutTwins } from "@/project/tasks";
import { text } from "@/text";

interface TaskFieldProps {
  /** Those that are on the person, in all projects. */
  mine: Task[];
  /** The project that is chosen in the form. */
  project: Project | undefined;
  chosen: Task | undefined;
  /** Nothing: no task after all. */
  onChoose(task: Task | undefined): void;
}

/** A task of GitHub for the first message. Whatever the person has to do stands on top, and everything else of the project can be looked for. */
export function TaskField({ mine, project, chosen, onChoose }: TaskFieldProps) {
  const words = text.task;
  return (
    <Picker
      label={words.one}
      title={words.choose}
      isEmpty={!chosen}
      shown={
        chosen ? (
          <span className="flex min-w-0 items-center gap-2">
            <TaskIcon task={chosen} className="size-4 shrink-0" />
            <span className="shrink-0 text-muted-foreground tabular-nums">{text.tasks.number(chosen.number)}</span>
            <span className="min-w-0 truncate">{chosen.title}</span>
          </span>
        ) : (
          words.choose
        )
      }
    >
      {(close) => {
        const choose = (task: Task | undefined) => {
          onChoose(task);
          close();
        };
        return (
          <>
            <Tasks mine={mine} project={project} chosen={chosen} onChoose={choose} />
            {chosen ? (
              <button
                type="button"
                onClick={() => choose(undefined)}
                className="flex min-h-control shrink-0 items-center gap-2.5 border-t px-3.5 text-start hover:bg-hover"
              >
                <CircleSlash className="size-4 text-muted-foreground" />
                {words.none}
              </button>
            ) : null}
          </>
        );
      }}
    </Picker>
  );
}

/** Those of the project that is chosen come first, and of others whatever is on the person. */
function Tasks({ mine, project, chosen, onChoose }: TaskFieldProps) {
  const { value } = useTasks(project?.id ?? "", project !== undefined);
  const isHere = ({ projectId }: Task) => project !== undefined && projectId === project.id;
  const own = byWorth(withoutTwins(mine.filter(({ over }) => !over)));
  const known = new Set(own.map(({ url }) => url));
  const others = byWorth((value?.tasks ?? []).filter(({ url, over }) => !over && !known.has(url)));
  const items = [...own.filter(isHere), ...own.filter((task) => !isHere(task)), ...others];
  const words = text.task;
  const isMixed = new Set(items.map(({ repository }) => repository)).size > 1;
  return (
    <PickList<Task>
      label={words.choose}
      items={items}
      idOf={({ url }) => url}
      wordsOf={wordsOf}
      chosen={chosen?.url}
      find={words.find}
      nothing={words.nothing}
      groupOf={({ url }) => (known.has(url) ? words.onMe : words.moreIn(project?.name ?? ""))}
      onChoose={onChoose}
    >
      {(task, looked, isChosen) => (
        <>
          <TaskIcon task={task} className="size-4 shrink-0 self-start mt-0.5" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className={cn("line-clamp-2 wrap-anywhere", isChosen && "font-medium")}>
              <Marked text={task.title} marks={marksOf(task.title, looked)} />
            </span>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-small text-muted-foreground tabular-nums">
              {text.tasks.number(task.number)}
              <StandSigns task={task} />
              {task.kind === "pull" ? <PullSign task={task} /> : null}
              {isMixed ? <span className="min-w-0 truncate">{task.repository}</span> : null}
            </span>
          </span>
          {isChosen ? <Check aria-hidden="true" className="size-4 shrink-0 text-primary-text" /> : null}
        </>
      )}
    </PickList>
  );
}
