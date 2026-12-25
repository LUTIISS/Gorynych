import { ExternalLink, MessageSquarePlus, RotateCw, UserRoundPlus } from "lucide-react";
import type { ReactNode } from "react";
import type { Task, TaskText } from "@/api/types";
import { Failure } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { ago, moment } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { isAlone } from "@/lib/windows";
import { tall } from "@/overview/row";
import { useBeginChat } from "@/project/begin-chat";
import { ChatChip } from "@/project/chat-chip";
import { useKnownTask, useTaskText } from "@/project/shelf";
import { WhoseSign } from "@/project/stands";
import { PullSign, takeWords, TaskIcon } from "@/project/task-line";
import { useData } from "@/state/data";
import { text } from "@/text";
import { useOpenTask } from "./open";
import { taskAt } from "./place";
import { StandMenu } from "./stand-menu";
import { canTake, take } from "./take";
import { quietLink, Talk } from "./talk";
import { Written } from "./written";

interface TaskViewProps {
  url: string;
  /** Names the place that the task lies in. */
  title(name: string): ReactNode;
  /** The way back, on a phone. */
  before?: ReactNode;
  /** The way out, on a wide screen. */
  after?: ReactNode;
}

/** A task as it is written on GitHub: what it is about, where it stands, what was said, and the way to begin a chat about it. */
export function TaskView({ url, title, before, after }: TaskViewProps) {
  const { value: read, problem, isLoading, again } = useTaskText(url);
  const known = useKnownTask(url);
  const now = useNow();
  const task = read?.task ?? known.task;
  const place = taskAt(url);
  const repository = place ? `https://${place.host}/${place.repository}` : "";
  const words = text.task;
  return (
    <>
      <header data-head className="shrink-0 border-b pt-safe-top pe-1.5 ps-4 max-md:has-[[data-before]]:ps-1">
        <div className="flex min-h-header items-center">
          {before}
          <div className="min-w-0 flex-1 py-1">
            {title(task ? `${text.tasks.kinds[task.kind]} ${text.tasks.number(task.number)}` : place ? words.name(place.number) : words.one)}
            <p className="truncate text-small text-muted-foreground">{place?.repository}</p>
          </div>
          <Tip label={text.tasks.askAgain}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={text.tasks.askAgain}
              disabled={isLoading}
              onClick={again}
              className="[&_svg]:size-4"
            >
              <RotateCw className={isLoading ? "animate-turn" : undefined} />
            </Button>
          </Tip>
          <Tip label={text.tasks.onGitHub}>
            <Button asChild variant="ghost" size="icon">
              <a href={url} target="_blank" rel="noreferrer" aria-label={text.tasks.onGitHub}>
                <ExternalLink className="size-4!" />
              </a>
            </Button>
          </Tip>
          {after}
        </div>
      </header>
      <div tabIndex={0} role="region" aria-label={words.text} className="scroller quiet-scrollbar min-h-0 flex-1 px-4 pt-4 pb-6 -outline-offset-2">
        <div className="mx-auto flex max-w-read flex-col gap-4">
          {task ? <Facts task={task} me={read?.me ?? known.me} read={read} now={now} repository={repository} /> : null}
          {read && problem ? (
            <p role="status" className="text-small text-soft-foreground">
              {words.old(problem, ago(read.at, now))}
            </p>
          ) : null}
          {read ? (
            <>
              {read.body.trim() ? (
                <Written source={read.body} repository={repository} />
              ) : (
                <p className="text-muted-foreground">{words.empty}</p>
              )}
              <Talk read={read} repository={repository} />
            </>
          ) : problem ? (
            <Failure title={words.failed} problem={problem} onRetry={again} />
          ) : (
            <Coming />
          )}
        </div>
      </div>
      {/* From a window of its own nothing leads to other places */}
      {task && !isAlone() ? <Foot task={task} /> : null}
    </>
  );
}

interface FactsProps {
  task: Task;
  me: string | undefined;
  /** Missing while it is on its way. */
  read: TaskText | undefined;
  now: number;
  repository: string;
}

function Facts({ task, me, read, now, repository }: FactsProps) {
  const words = text.task;
  const { changes } = read ?? {};
  return (
    <div className="flex flex-col gap-2.5">
      <h3 className="text-title font-semibold wrap-anywhere">
        <TaskIcon task={task} className="me-1.5 inline size-4 align-[-0.1em]" />
        {task.title}
      </h3>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small">
        {task.stands.map((stand) => (
          <StandMenu key={stand.board} task={task} stand={stand} />
        ))}
        <span className="text-soft-foreground">
          {task.kind === "pull" && !task.over ? <PullSign task={task} /> : words[task.kind][task.over ?? "open"]}
        </span>
      </div>
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground tabular-nums">
        {read ? (
          <>
            <span>
              <span className="sr-only">{words.author} </span>
              {read.author ?? words.nobody}
            </span>
            <time dateTime={read.createdAt} title={moment(read.createdAt, now)}>
              {ago(read.createdAt, now)}
            </time>
          </>
        ) : null}
        <WhoseSign task={task} me={me} />
        {canTake(task, me) ? (
          <Button
            variant="ghost"
            size="compact"
            onClick={() => void take(task, me)}
            className="-mx-2 -my-1 h-7 px-2 font-normal pointer-coarse:h-control"
          >
            <UserRoundPlus />
            {words.take(task.assignees.length)}
          </Button>
        ) : null}
        {task.labels.map((label) => (
          <Pill key={label} className="px-2 py-0 font-normal">
            {label}
          </Pill>
        ))}
      </p>
      {changes ? (
        <p className="flex flex-wrap items-center gap-x-2 text-small text-muted-foreground tabular-nums">
          <span>{words.files(changes.files)}</span>
          <span className="text-success">+{changes.added}</span>
          <span className="text-danger">−{changes.removed}</span>
          {task.branch ? (
            <span className="max-w-full min-w-0 truncate" title={task.branch}>
              {task.branch}
            </span>
          ) : null}
          {changes.remarks > 0 ? (
            <a href={`${task.url}/files`} target="_blank" rel="noreferrer" className={cn(quietLink, tall)}>
              {words.remarks(changes.remarks)}
            </a>
          ) : null}
        </p>
      ) : null}
      <Others task={task} repository={repository} />
    </div>
  );
}

/** What belongs to it: the pull request of an issue or the other way round, and the chats here that are about it. */
function Others({ task, repository }: { task: Task; repository: string }) {
  const openTask = useOpenTask();
  const all = useData((data) => data.chats);
  const chats = all.filter(({ id, deletedAt }) => task.chats.includes(id) && !deletedAt);
  const words = text.task;
  if (task.with.length + chats.length === 0) return null;
  const path = task.kind === "pull" ? "issues" : "pull";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small">
      {task.with.length > 0 ? (
        <span className="text-muted-foreground">
          {task.kind === "pull" ? words.closes : words.isDoneIn}
          {task.with.map((number) => (
            <a
              key={number}
              {...openTask(`${repository}/${path}/${number}`)}
              className={cn(
                quietLink,
                "ms-1.5 text-foreground",
                "pointer-coarse:inline-flex pointer-coarse:min-h-control pointer-coarse:min-w-control pointer-coarse:items-center",
              )}
            >
              {text.tasks.number(number)}
            </a>
          ))}
        </span>
      ) : null}
      {chats.length > 0 ? (
        <ul aria-label={text.tasks.belongs} className="flex min-w-0 flex-wrap gap-1.5">
          {chats.map((chat) => (
            <li key={chat.id} className="flex min-w-0">
              <ChatChip chat={chat} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Foot({ task }: { task: Task }) {
  const begin = useBeginChat();
  const hasChat = useData((data) => data.chats.some(({ id, deletedAt }) => task.chats.includes(id) && !deletedAt));
  return (
    <footer className="shrink-0 border-t px-4 pt-3 above-home-bar">
      <Button
        variant={hasChat ? "secondary" : "primary"}
        onClick={() => begin({ projectId: task.projectId, words: takeWords(task), folder: task.trees[0] })}
        className="w-full md:w-auto"
      >
        <MessageSquarePlus />
        {hasChat ? text.task.beginAnother : text.tasks.begin}
      </Button>
    </footer>
  );
}

/** Stands for words that are on their way. */
function Coming() {
  const isSlow = useSlow(true);
  if (!isSlow) return null;
  return (
    <div role="status" aria-label={text.common.loading} className="flex flex-col gap-2.5">
      {["w-full", "w-11/12", "w-2/3", "w-full", "w-1/2"].map((width, place) => (
        <div key={place} className={cn("skeleton h-4 rounded-md", width)} />
      ))}
    </div>
  );
}
