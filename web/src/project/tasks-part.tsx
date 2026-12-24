import { GitBranch, MessageSquarePlus, NotebookText, RotateCw } from "lucide-react";
import { useMemo, useState } from "react";
import type { Task } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { ago, shortAgo } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { inApp } from "@/lib/windows";
import { Coming } from "@/overview/at-hand";
import { usePlace } from "@/overview/context";
import { Toggle } from "@/overview/plan";
import { tall } from "@/overview/row";
import { openNoteOf } from "@/project/actions";
import { useBeginChat } from "@/project/begin-chat";
import { ChatChip } from "@/project/chat-chip";
import { chip, chipToPress, Part } from "@/project/part";
import { useTasks } from "@/project/shelf";
import { takeWords, TaskIcon, taskColors, useTaskMenu } from "@/project/task-line";
import { byWorth, stateOf } from "@/project/tasks";
import { WideRow } from "@/project/wide-row";
import { useData } from "@/state/data";
import { text } from "@/text";

const MOST = 6;

/** Issues and pull requests of GitHub, each with what lies on the Mac about it. */
export function TasksPart() {
  const { project } = usePlace();
  const { value, isLoading, problem, again } = useTasks(project.id);
  const now = useNow();
  const isSlow = useSlow(value === undefined && isLoading);
  const sorted = useMemo(() => byWorth(value?.tasks ?? []), [value]);
  const words = text.tasks;
  const pulls = sorted.filter(({ kind }) => kind === "pull");
  const issues = sorted.filter(({ kind }) => kind === "issue");
  // What GitHub has said about the last try, or why it could not be asked at all.
  const trouble = value?.problem ?? (problem === undefined ? undefined : words.failed(problem));

  return (
    <Part
      title={words.title}
      below={
        value && sorted.length > 0 ? (
          <p className="text-small text-muted-foreground">{words.asOf(ago(value.at, now))}</p>
        ) : undefined
      }
      side={
        <Tip label={words.askAgain}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={words.askAgain}
            disabled={isLoading}
            onClick={again}
            className="[&_svg]:size-4"
          >
            <RotateCw className={isLoading ? "animate-turn" : undefined} />
          </Button>
        </Tip>
      }
    >
      {trouble === undefined ? null : (
        <p role="status" className="px-4 py-3 text-small text-soft-foreground wrap-anywhere not-last:border-b">
          {trouble}
        </p>
      )}
      {value === undefined && isSlow ? (
        <div className="px-4 py-2">
          <Coming lines={3} />
        </div>
      ) : null}
      {value !== undefined && trouble === undefined && sorted.length === 0 ? (
        <p className="px-4 py-3 text-small text-muted-foreground">{words.none}</p>
      ) : null}
      <Group title={words.pulls} tasks={pulls} now={now} />
      <Group title={words.issues} tasks={issues} now={now} />
    </Part>
  );
}

function Group({ title, tasks, now }: { title: string; tasks: Task[]; now: number }) {
  const [showsAll, setShowsAll] = useState(false);
  if (tasks.length === 0) return null;
  const shown = showsAll || tasks.length <= MOST + 1 ? tasks : tasks.slice(0, MOST);
  return (
    <div className="px-4 py-2 not-first:border-t">
      <h3 className="flex min-h-row items-center gap-2 text-small font-medium text-muted-foreground">
        {title}
        <span className="font-normal tabular-nums">{tasks.length}</span>
      </h3>
      <ul aria-label={title}>
        {shown.map((task) => (
          <TaskRow key={task.number} task={task} now={now} />
        ))}
      </ul>
      {tasks.length > MOST + 1 ? (
        <Toggle isOpen={showsAll} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? text.overview.less : text.overview.stepsMore(tasks.length - MOST)}
        </Toggle>
      ) : null}
    </div>
  );
}

function TaskRow({ task, now }: { task: Task; now: number }) {
  const { project } = usePlace();
  const begin = useBeginChat();
  const groups = useTaskMenu(task);
  const state = stateOf(task);
  const words = text.tasks;
  const { number, title, url, labels, assignees, updatedAt, branch } = task;
  const twins = task.with.map(words.number).join(", ");
  const folder = task.trees.find((path) => path !== project.path);
  const facts = [
    task.kind === "pull" && branch,
    twins && (task.kind === "pull" ? words.closes(twins) : words.hasPull(twins)),
    assignees.length > 0 && assignees.join(", "),
  ].filter(Boolean);
  return (
    <WideRow
      mark={<TaskIcon task={task} />}
      time={{ at: updatedAt, words: shortAgo(updatedAt, now) }}
      tool={{
        label: words.begin,
        about: title,
        icon: MessageSquarePlus,
        run: () => begin({ projectId: project.id, words: takeWords(task), folder }),
      }}
      menu={{ label: words.actions(number), groups }}
      title={
        <a href={url} target="_blank" rel="noreferrer" title={words.onGitHub} className={cn("rounded-sm hover:underline", tall)}>
          {title}
        </a>
      }
    >
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground tabular-nums">
        <span>{words.number(number)}</span>
        {task.kind === "pull" || state === "started" ? <span className={taskColors[state]}>{words.states[state]}</span> : null}
        {facts.map((fact) => (
          <span key={fact as string} className="min-w-0 truncate">
            {fact}
          </span>
        ))}
        {labels.map((label) => (
          <Pill key={label} className="px-2 py-0 font-normal">
            {label}
          </Pill>
        ))}
      </p>
      <Belongings task={task} />
    </WideRow>
  );
}

/** What was found on the Mac about a task. It is a proposal: a name that is alike may be about something else. */
function Belongings({ task }: { task: Task }) {
  const { project } = usePlace();
  const chats = useData((data) => data.chats);
  const known = chats.filter(({ id, deletedAt }) => task.chats.includes(id) && !deletedAt);
  if (task.trees.length + known.length + task.notes.length === 0) return null;
  return (
    <ul aria-label={text.tasks.belongs} className="mt-1.5 flex flex-wrap gap-1.5">
      {task.trees.map((path) => (
        <li key={path} className={chip} title={path}>
          <GitBranch aria-hidden="true" />
          <span className="truncate">{path.split("/").at(-1)}</span>
          <span className="sr-only">{text.trees.one}</span>
        </li>
      ))}
      {known.map((chat) => (
        <li key={chat.id} className="flex min-w-0 max-w-72">
          <ChatChip chat={chat} />
        </li>
      ))}
      {task.notes.map(({ path, name }) => (
        <li key={path} className="flex min-w-0 max-w-72">
          {inApp() ? (
            <button type="button" title={text.notes.open} onClick={() => void openNoteOf(project.id, path)} className={chipToPress}>
              <span className={chip}>
                <NotebookText aria-hidden="true" />
                <span className="truncate">{name}</span>
              </span>
            </button>
          ) : (
            <span className={chip} title={path}>
              <NotebookText aria-hidden="true" />
              <span className="truncate">{name}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
