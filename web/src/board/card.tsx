import { MessageSquarePlus } from "lucide-react";
import { memo, type PointerEvent, useId } from "react";
import type { Chat, Task } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { StatusSlot, statusWords, useStatus } from "@/components/chat-status";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { headsOf, isAtWork } from "@/lib/chats";
import { cn } from "@/lib/cn";
import type { Status } from "@/lib/status";
import { shortAgo } from "@/lib/time";
import { useStands } from "@/overview/brief";
import { useBeginChat } from "@/project/begin-chat";
import { StandSigns, WhoseSign } from "@/project/stands";
import { PullSign, takeWords, TaskIcon } from "@/project/task-line";
import { peopleOf, useChatMenu } from "@/shell/chat-row";
import { useOpenTask, useStaysSeen } from "@/task/open";
import { titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { text } from "@/text";
import { type About, type Column, stageOf } from "./columns";
import { lineOf } from "./line";

/** What a card needs from the board. The same for all of them, so that one that has not changed is not drawn again. */
export interface CardProps<C extends string = Column> {
  now: number;
  column: C;
  /** Its name, where cards of several projects stand together. */
  project?: string;
  /** Tab comes to this one, and the arrows lead on from it. */
  isStop: boolean;
  /** It is in the hand at the moment. */
  isHeld: boolean;
  onPress(event: PointerEvent<HTMLElement>, id: string): void;
}

export const card = cn(
  "group/card relative flex flex-col gap-1.5 rounded-xl border p-3 text-small transition-[border-color,opacity] duration-150",
  "has-[[data-go]:focus-visible]:outline-2 has-[[data-go]:focus-visible]:outline-offset-2 has-[[data-go]:focus-visible]:outline-ring",
);

/** In front of the first word, so that all lines of a card begin at one edge. */
export const sign = "me-1.5 inline-flex align-[-0.1em]";

/** What else there is to know, in a few words beside each other. */
export const line = "flex min-w-0 gap-x-2 text-muted-foreground tabular-nums";

/** The one that is read beside the board. */
export const opened = "border-ring hover:border-ring";

/** The whole card is one thing to press, named by its title. What else can be pressed lies over it. */
export const go = "absolute inset-0 rounded-xl outline-none";

/** Stands where the time is, and comes with the mouse and with the focus. A finger always sees it. */
const dots = cn(
  "absolute end-1 bottom-1 size-7 bg-card opacity-0 transition-opacity duration-150 data-[state=open]:opacity-100",
  "group-hover/card:opacity-100 focus-visible:opacity-100",
  // Over the link that covers the whole card.
  "pointer-coarse:relative pointer-coarse:end-0 pointer-coarse:bottom-0 pointer-coarse:-my-2 pointer-coarse:-me-2 pointer-coarse:size-control pointer-coarse:opacity-100",
);

interface ChatCardProps extends CardProps {
  chat: Chat;
  /** The tasks it is about, with what has come of them. */
  about?: About[];
  /** Puts it somewhere else, from its menu. */
  moves(chat: Chat, column: Column): MenuGroups[number];
}

export const ChatCard = memo(function ChatCard(props: ChatCardProps) {
  const { chat, now, column, project, about = [], isStop, isHeld, onPress, moves } = props;
  const status = useStatus(chat);
  const name = useId();
  const menu = useChatMenu(chat);
  const groups = [moves(chat, column), ...menu];
  const facts = [project, chat.folder?.split("/").at(-1)].filter(Boolean);
  const words = status === "waits" || status === "works" ? undefined : statusWords(chat, status);
  return (
    <WithContextMenu groups={groups}>
      <li
        data-card={chat.id}
        onPointerDown={(event) => onPress(event, chat.id)}
        className={cn(card, "bg-card hover:border-input data-[state=open]:border-input", isHeld && "opacity-40")}
      >
        <p id={name} className={cn("line-clamp-3 wrap-anywhere", status !== "quiet" && "font-medium")}>
          {status === "quiet" ? null : <StatusSlot status={status} {...headsOf(chat)} className={sign} />}
          {titleOf(chat)}
          {words ? <span className="sr-only"> {words}</span> : null}
        </p>
        <ChatLink
          chatId={chat.id}
          data-go
          aria-labelledby={name}
          draggable={false}
          tabIndex={isStop ? 0 : -1}
          className={go}
        />
        <Doing chat={chat} status={status} column={column} />
        {facts.length + about.length > 0 ? (
          <p className={cn(line, "flex-wrap")}>
            {facts.map((fact) => (
              <span key={fact} className="min-w-0 truncate">
                {fact}
              </span>
            ))}
            {about.map(({ task, pull }) => (
              <span key={task.url} className={cn(line, "flex-wrap")}>
                {text.tasks.number(task.number)}
                <StandSigns task={task} />
                {pull ? <PullSign task={pull} /> : null}
              </span>
            ))}
          </p>
        ) : null}
        <div className="mt-auto flex min-h-4 items-center gap-1.5">
          {chat.members.map((member) => (
            <ProviderMark key={member.id} provider={member.provider} busy={isAtWork(member)} className="size-3.5" />
          ))}
          <time dateTime={chat.updatedAt} className="ms-auto text-label text-muted-foreground tabular-nums">
            {shortAgo(chat.updatedAt, now)}
          </time>
          <MoreButton label={text.actions.label(titleOf(chat))} groups={groups} tabIndex={isStop ? 0 : -1} className={dots} />
        </div>
      </li>
    </WithContextMenu>
  );
});

/** Under the title: who waits, what goes on, why a chat at rest is not over, or where it stands. */
function Doing({ chat, status, column }: { chat: Chat; status: Status; column: Column }) {
  const line = useData((data) => (status === "works" ? lineOf(chat, data.live) : undefined));
  const stands = useStands(chat, status);
  if (status === "waits") return <p className="truncate text-warning">{peopleOf(chat)}</p>;
  if (status === "works") return <p className="truncate text-muted-foreground">{line ?? peopleOf(chat)}</p>;
  const isUnfinished = column === "queue" && !stageOf(chat) && chat.outcome !== undefined && chat.outcome !== "done";
  if (isUnfinished) {
    return (
      <p className="truncate text-muted-foreground">{chat.outcome === "failed" ? text.member.failed : text.member.stopped}</p>
    );
  }
  return stands ? <p className="line-clamp-2 text-soft-foreground wrap-anywhere">{stands}</p> : null;
}

interface TaskCardProps extends CardProps {
  task: Task;
  /** Cards of everybody stand together, and it is said whose this one is. */
  isAmongAll: boolean;
  /** Who the person is there. */
  me?: string;
  /** It is read right now, beside the board. */
  isOpen: boolean;
}

export const taskId = ({ url }: Task) => `task ${url}`;

/** Pale: a task that no chat has taken yet. */
export const TaskCard = memo(function TaskCard(props: TaskCardProps) {
  const { task, project, isAmongAll, me, isStop, isOpen, isHeld, onPress } = props;
  const begin = useBeginChat();
  const openTask = useOpenTask();
  const place = useStaysSeen<HTMLLIElement>(isOpen);
  const name = useId();
  const id = taskId(task);
  const words = text.tasks;
  return (
    <li
      ref={place}
      data-card={id}
      onPointerDown={(event) => onPress(event, id)}
      className={cn(card, "border-dashed bg-background hover:border-input", isOpen && opened, isHeld && "opacity-40")}
    >
      <p id={name} className="line-clamp-3 text-soft-foreground wrap-anywhere">
        <TaskIcon task={task} className={cn(sign, "size-3.5")} />
        {task.title}
      </p>
      <a
        {...openTask(task.url)}
        aria-current={isOpen || undefined}
        data-go
        aria-labelledby={name}
        draggable={false}
        tabIndex={isStop ? 0 : -1}
        className={go}
      />
      <div className="flex items-end gap-2">
        <p className={cn(line, "flex-1 flex-wrap")}>
          <StandSigns task={task} />
          {task.kind === "pull" ? <PullSign task={task} /> : null}
          {/* Without a project here only its repository tells where it is from */}
          {[words.number(task.number), task.projectId ? project : task.repository, ...task.labels].filter(Boolean).map((fact) => (
            <span key={fact} className="min-w-0 truncate">
              {fact}
            </span>
          ))}
          {isAmongAll ? <WhoseSign task={task} me={me} /> : null}
        </p>
        <Button
          variant="ghost"
          size="icon"
          tabIndex={isStop ? 0 : -1}
          title={words.begin}
          aria-label={`${words.begin}: ${task.title}`}
          onClick={() => begin({ projectId: task.projectId, words: takeWords(task), folder: task.trees[0] })}
          className="relative -m-1.5 size-7 pointer-coarse:-m-2.5 pointer-coarse:size-control [&_svg]:size-4"
        >
          <MessageSquarePlus />
        </Button>
      </div>
    </li>
  );
});
