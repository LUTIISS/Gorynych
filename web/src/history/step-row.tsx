import { ArrowUp, MessageSquare } from "lucide-react";
import { memo, useId } from "react";
import type { Chat, HistoryStep, Tree } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { ProviderMark } from "@/components/provider-mark";
import { Tip } from "@/components/ui/tooltip";
import { working } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { clock, isSameDay, shortAgo } from "@/lib/time";

import { cover } from "@/overview/row";
import { ChatChip } from "@/project/chat-chip";
import { useChatsIn } from "@/project/tree-line";
import { titleOf } from "@/state/chat-actions";
import { text } from "@/text";
import { useShowFiles } from "@/worktrees/show-files";
import type { Row } from "./graph";
import { colorOf, type Frame, Lanes } from "./lanes";
import type { Loose, Sign } from "./rows";
import { Signs } from "./signs";
import { StepDetails } from "./step-details";

/** So many names stand beside a commit. The others are counted, and seen when it is open. */
const SIGNS = 3;

/** One line of words, or on a narrow page several, the first of them always on the height of the dot. */
const words = "relative flex min-w-0 flex-col gap-x-4 gap-y-1 rounded-lg px-2 py-2.25 text-small transition-colors duration-150 hover:bg-hover pointer-coarse:py-3.25 @2xl:flex-row @2xl:items-center";
const first = "flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 @2xl:flex-nowrap";

interface StepRowProps {
  row: Row<HistoryStep>;
  frame: Frame;
  signs: readonly Sign[];
  /** The folder of the project. */
  own?: string;
  /** In which it was made. */
  chat?: Chat;
  /** The day under which it stands. */
  day: string;
  now: number;
  isOpen: boolean;
  onToggle(hash: string): void;
}

/** One commit: what it is about, what leads to it, whose work it was and when it came. A press opens what it has changed. */
export const StepRow = memo(function StepRow({ row, frame, signs, own, chat, day, now, isOpen, onToggle }: StepRowProps) {
  const { step } = row;
  const [title, body] = [useId(), useId()];
  const isMerge = step.parents.length > 1;
  return (
    <li data-step={step.hash} className="flex min-w-0 gap-1">
      <Lanes row={row} frame={frame} isMerge={isMerge} isHere={own !== undefined && signs.some(({ tree }) => tree?.path === own)} />
      <div className="min-w-0 flex-1">
        <div className={cn(words, isOpen && "bg-hover")}>
          <button
            type="button"
            aria-labelledby={title}
            aria-expanded={isOpen}
            aria-controls={isOpen ? body : undefined}
            onClick={() => onToggle(step.hash)}
            className={cover}
          />
          <span className={first}>
            <span
              id={title}
              className={cn("min-w-0 max-@2xl:line-clamp-2 max-@2xl:basis-full @2xl:truncate", isMerge ? "text-muted-foreground" : "font-medium")}
            >
              {step.subject}
            </span>
            <Signs signs={signs} own={own} color={colorOf(row.color)} most={SIGNS} />
          </span>
          {/* On a wide page these stand one under another, whatever there is of them */}
          <span className="flex min-w-0 items-center gap-3 text-muted-foreground @2xl:w-72 @2xl:shrink-0 @4xl:w-84">
            <span className="flex min-w-0 flex-1">
              <MadeBy step={step} chat={chat} />
            </span>
            {step.alone ? (
              <Tip label={text.history.alone}>
                <span className="relative flex shrink-0">
                  <ArrowUp aria-hidden="true" className="size-3.5" />
                  <span className="sr-only">{text.history.alone}</span>
                </span>
              </Tip>
            ) : null}
            <time dateTime={step.at} className="shrink-0 text-label whitespace-nowrap tabular-nums @2xl:w-15 @2xl:text-end">
              {isSameDay(step.at, Date.parse(day)) ? clock(step.at) : shortAgo(step.at, now)}
            </time>
          </span>
        </div>
        {isOpen ? <StepDetails id={body} step={step} chat={chat} signs={signs.slice(SIGNS)} color={colorOf(row.color)} /> : null}
      </div>
    </li>
  );
});

/** The chat and the head in it, or the name that git has when that is not the person. */
export function MadeBy({ step, chat, className }: { step: HistoryStep; chat?: Chat; className?: string }) {
  if (!chat) return step.mine ? null : <span className={cn("min-w-0 truncate", className)}>{step.who}</span>;
  const member = chat.members.find(({ id }) => id === step.memberId);
  const title = titleOf(chat);
  return (
    <ChatLink
      chatId={chat.id}
      title={title}
      className={cn("relative flex min-w-0 items-center gap-1.5 hover:text-foreground hover:underline pointer-coarse:-my-3.25 pointer-coarse:py-3.25", className)}
    >
      {member ? <ProviderMark provider={member.provider} className="size-3.5" /> : <MessageSquare aria-hidden="true" className="size-3.5 shrink-0" />}
      <span className="truncate">{title}</span>
    </ChatLink>
  );
}

interface LooseRowProps {
  row: Row<Loose>;
  frame: Frame;
  own?: string;
  /** Several folders stand at the same commit, so it has to say which one it is. Otherwise the commit under it does. */
  isNamed: boolean;
}

const nameOf = ({ branch, path }: Tree) => branch ?? path.split("/").at(-1)!;

/** What lies in a folder and is in no commit yet, with those who are at it. A press shows the files. */
export function LooseRow({ row, frame, own, isNamed }: LooseRowProps) {
  const { tree } = row.step;
  const show = useShowFiles();
  const busy = useChatsIn(tree).filter((chat) => working(chat).length > 0);
  const isOwn = tree.path === own;
  const said = text.history.loose(tree.changed);
  const sign: Sign = { kind: tree.branch ? "branch" : "copy", name: nameOf(tree), tree };
  return (
    <li className="flex min-w-0 gap-1">
      <Lanes row={row} frame={frame} isLoose />
      <div className={cn(words, "flex-1")}>
        <button type="button" aria-label={`${said}, ${sign.name}`} title={text.worktrees.showFiles} onClick={() => show(isOwn ? undefined : tree.path)} className={cover} />
        <span className={first}>
          <span className="min-w-0 text-soft-foreground @2xl:truncate">{said}</span>
          {isNamed ? <Signs signs={[sign]} own={own} color={colorOf(row.color)} /> : null}
        </span>
        {busy.length > 0 ? (
          <ul aria-label={text.trees.worksHere} className="relative -my-0.5 flex min-w-0 flex-wrap gap-1.5">
            {busy.map((chat) => (
              <li key={chat.id} className="flex min-w-0 max-w-72">
                <ChatChip chat={chat} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </li>
  );
}

