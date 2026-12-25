import {
  CircleCheck,
  CircleDot,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestDraft,
  type LucideIcon,
  MessageSquare,
  MessageSquarePlus,
} from "lucide-react";
import { useId } from "react";
import { useLocation } from "wouter";
import type { Task } from "@/api/types";
import type { MenuGroups } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { chatAddress, isAlone, openChatWindow } from "@/lib/windows";
import { usePlace } from "@/overview/context";
import { SayButton } from "@/overview/items";
import { cover, Row } from "@/overview/row";
import { useBeginChat } from "@/project/begin-chat";
import { StandSigns } from "@/project/stands";
import { stateOf, type TaskState } from "@/project/tasks";
import { titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { useHasField } from "@/state/field";
import { useOpenTask } from "@/task/open";
import { text } from "@/text";

/** The colour says whether somebody has to do something. Everything else is quiet. */
export const taskColors: Partial<Record<TaskState, string>> = {
  asked: "text-warning",
  failing: "text-danger",
  changes: "text-warning",
  ready: "text-success",
};

export function TaskIcon({ task, className }: { task: Task; className?: string }) {
  if (task.over) {
    const Icon = task.over === "merged" ? GitMerge : CircleCheck;
    return <Icon aria-hidden="true" className={cn("text-muted-foreground", className)} />;
  }
  const Icon: LucideIcon = task.kind === "issue" ? CircleDot : task.draft ? GitPullRequestDraft : GitPullRequest;
  return <Icon aria-hidden="true" className={cn(taskColors[stateOf(task)] ?? "text-muted-foreground", className)} />;
}

/** What a pull request waits for. */
export function PullSign({ task }: { task: Task }) {
  const state = stateOf(task);
  return <span className={taskColors[state]}>{text.tasks.states[state]}</span>;
}

export const takeWords = ({ number, title, url }: Task) => text.tasks.take(number, title, url);

/** Its chats, and a new one about it. */
export function useTaskMenu(task: Task): MenuGroups {
  const { project, say } = usePlace();
  const begin = useBeginChat();
  const [, navigate] = useLocation();
  const chats = useData((data) => data.chats);
  const hasField = useHasField();
  const known = chats.filter(({ id, deletedAt }) => task.chats.includes(id) && !deletedAt);
  const words = text.tasks;
  const folder = task.trees.find((path) => path !== project.path);
  const newChat = {
    label: words.begin,
    icon: MessageSquarePlus,
    run: () => begin({ projectId: project.id, words: takeWords(task), folder }),
  };
  return [
    [
      // With no chat at hand both would do the same.
      ...(say && hasField
        ? [{ label: say.label, icon: say.icon, run: () => say.run(takeWords(task)), takesFocus: true }]
        : []),
      ...(isAlone() ? [] : [newChat]),
      { label: words.onGitHub, icon: ExternalLink, run: () => void window.open(task.url, "_blank", "noreferrer") },
    ],
    known.map((chat) => ({
      label: text.overview.openChat(titleOf(chat)),
      icon: MessageSquare,
      run: () => (isAlone() ? openChatWindow(chat.id) : navigate(chatAddress(chat.id))),
    })),
  ];
}

/** A task in two lines: what it is about, and what it wants. */
export function TaskLine({ task }: { task: Task }) {
  const { say } = usePlace();
  const groups = useTaskMenu(task);
  const openTask = useOpenTask();
  const name = useId();
  const state = stateOf(task);
  const words = text.tasks;
  return (
    <Row
      mark={<TaskIcon task={task} />}
      tool={<SayButton say={say} words={takeWords(task)} about={task.title} />}
      menu={{ label: words.actions(task.number), groups }}
    >
      <p id={name} className="line-clamp-2 wrap-anywhere">
        {task.title}
      </p>
      <p className="flex gap-2 text-muted-foreground tabular-nums">
        <span className="sr-only">{words.kinds[task.kind]}</span>
        {words.number(task.number)}
        <StandSigns task={task} />
        <span className={cn("min-w-0 truncate", taskColors[state])}>
          {task.kind === "issue" && task.labels.length > 0 ? task.labels.join(", ") : words.states[state]}
        </span>
      </p>
      <a {...openTask(task.url)} aria-labelledby={name} className={cover} />
    </Row>
  );
}
