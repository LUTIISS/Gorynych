import { ExternalLink, MessageSquarePlus, StickyNote, UserRoundPlus } from "lucide-react";
import { memo, useId } from "react";
import type { TeamCard as Card } from "@/api/types";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { useBeginChat } from "@/project/begin-chat";
import { ChatChip } from "@/project/chat-chip";
import { WhoseSign } from "@/project/stands";
import { PullSign, takeWords, TaskIcon } from "@/project/task-line";
import { useData } from "@/state/data";
import { text } from "@/text";
import { useOpenTask, useStaysSeen } from "@/task/open";
import { canTake, take } from "@/task/take";
import { type CardProps, card as look, go, line, opened, sign } from "./card";
import { titleOfCard } from "./team";

interface TeamCardProps extends CardProps<string> {
  card: Card;
  /** Where a card leads that has no task of its own. */
  board?: string;
  /** Tasks of several repositories stand together, and it is said where this one is from. */
  isMixed: boolean;
  /** Cards of everybody stand together, and it is said whose this one is. */
  isAmongAll: boolean;
  /** Who the person is there. */
  me?: string;
  /** It is read right now, beside the board. */
  isOpen: boolean;
  /** Puts it somewhere else, from its menu. */
  moves(card: Card, column: string): MenuGroups[number];
}

/** A task as it stands on the board of the team, with the chats here that are about it. */
export const TeamCard = memo(function TeamCard(props: TeamCardProps) {
  const { card, column, board, isMixed, isAmongAll, me, isStop, isOpen, isHeld, onPress, moves } = props;
  const { task } = card;
  const title = titleOfCard(card);
  const begin = useBeginChat();
  const openTask = useOpenTask();
  const place = useStaysSeen<HTMLLIElement>(isOpen);
  const name = useId();
  const all = useData((data) => data.chats);
  const chats = all.filter(({ id, deletedAt }) => task?.chats.includes(id) && !deletedAt);
  const words = text.tasks;
  const href = task?.url ?? board;
  const beginChat = () => begin({ projectId: task?.projectId, words: task ? takeWords(task) : title, folder: task?.trees[0] });
  const groups: MenuGroups = [
    [
      { label: words.begin, icon: MessageSquarePlus, run: beginChat },
      ...(task && canTake(task, me) ? [{ label: text.task.take(task.assignees.length), icon: UserRoundPlus, run: () => void take(task, me) }] : []),
      ...(href ? [{ label: words.onGitHub, icon: ExternalLink, run: () => void window.open(href, "_blank", "noreferrer") }] : []),
    ],
    moves(card, column),
  ];
  const facts = task ? [words.number(task.number), isMixed ? task.repository.split("/").at(-1) : undefined, ...task.labels] : [];
  return (
    <WithContextMenu groups={groups}>
      <li
        ref={place}
        data-card={card.id}
        onPointerDown={(event) => onPress(event, card.id)}
        className={cn(look, "bg-card hover:border-input data-[state=open]:border-input", isOpen && opened, isHeld && "opacity-40")}
      >
        <p id={name} className={cn("line-clamp-3 wrap-anywhere", task?.over && "text-soft-foreground")}>
          {task ? (
            <TaskIcon task={task} className={cn(sign, "size-3.5")} />
          ) : (
            <StickyNote aria-hidden="true" className={cn(sign, "size-3.5 text-muted-foreground")} />
          )}
          {title}
        </p>
        <a
          // A note is written on the board itself, and is read there.
          {...(task ? openTask(task.url) : { href, target: "_blank", rel: "noreferrer", title: words.onGitHub })}
          aria-current={isOpen || undefined}
          data-go
          aria-labelledby={name}
          draggable={false}
          tabIndex={isStop ? 0 : -1}
          className={go}
        />
        {chats.length > 0 ? (
          <ul aria-label={words.belongs} className="relative flex w-fit max-w-full flex-wrap gap-1.5">
            {chats.map((chat) => (
              <li key={chat.id} className="flex min-w-0">
                <ChatChip chat={chat} />
              </li>
            ))}
          </ul>
        ) : null}
        {task?.kind === "pull" && !task.over ? (
          <p className="text-muted-foreground">
            <PullSign task={task} />
          </p>
        ) : null}
        <div className="flex items-end gap-1">
          <p className={cn(line, "flex-1 flex-wrap self-center")}>
            {task ? null : <span>{text.team.note}</span>}
            {facts.filter(Boolean).map((fact) => (
              <span key={fact} className="min-w-0 truncate">
                {fact}
              </span>
            ))}
            {task && isAmongAll ? <WhoseSign task={task} me={me} /> : null}
          </p>
          <span className="relative -my-1 -me-1.5 flex shrink-0 pointer-coarse:-my-2.5 pointer-coarse:-me-2">
            {chats.length === 0 ? (
              <Button
                variant="ghost"
                size="icon"
                tabIndex={isStop ? 0 : -1}
                title={words.begin}
                aria-label={`${words.begin}: ${title}`}
                onClick={beginChat}
                className="size-7 pointer-coarse:size-control [&_svg]:size-4"
              >
                <MessageSquarePlus />
              </Button>
            ) : null}
            <MoreButton
              label={text.actions.label(title)}
              groups={groups}
              tabIndex={isStop ? 0 : -1}
              className="size-7 pointer-coarse:size-control"
            />
          </span>
        </div>
      </li>
    </WithContextMenu>
  );
});
