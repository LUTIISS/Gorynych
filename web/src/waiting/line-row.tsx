import {
  AlarmClock,
  ArrowDown,
  ArrowUp,
  CircleStop,
  CornerDownRight,
  GripVertical,
  Paperclip,
  Pencil,
  RotateCw,
  X,
} from "lucide-react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import type { Waiting } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { callOf } from "@/slash/find";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { isCall } from "./waiting";

/** What stands in a row: a message of the line, or one that is about to come into it. */
export type Shown = Pick<Waiting, "text" | "to" | "files" | "repeated" | "editing" | "now">;

export interface LineRowProps {
  message: Shown;
  /** Counted from 0, and how many there are. */
  place: number;
  all: number;
  /** It goes as one message with the row before or after it. */
  isJoined: boolean;
  /** Tab leads to one row, and the arrows to the others. */
  isCurrent: boolean;
  /** Somebody is at work, and would have to be stopped for it, or read it in the middle. */
  isInTheWay: boolean;
  /** It is on its way to the Mac: it looks as it will, and nothing can be done with it yet. */
  isComing: boolean;
  /** Without stopping anybody. */
  onNow(): void;
  onStop(): void;
  onEdit(): void;
  onMove(place: number): void;
  onRemove(): void;
  onGrab?(event: PointerEvent<HTMLElement>): void;
  onKeyDown(event: KeyboardEvent<HTMLElement>): void;
}

/** Enough to know it by. */
const short = (words: string) => (words.length > 40 ? `${words.slice(0, 40).trimEnd()}…` : words);

const wordsOf = ({ text: words, files = [] }: Shown) => words || files.map(({ name }) => name).join(", ");

export function LineRow(props: LineRowProps) {
  const { message, place, all, isJoined, isCurrent, isInTheWay, isComing } = props;
  const words = wordsOf(message);
  const called = (action: string) => text.line.forOne(action, short(words));
  const tabIndex = isCurrent ? undefined : -1;
  // What the program has already is not the person's any more. Only a stop brings it back.
  const isGiven = message.now === "given";
  const goesInto = isInTheWay && !isGiven && !isCall(message);
  const stop = { label: text.line.stopFor, icon: CircleStop, run: props.onStop };
  const first = isInTheWay ? [...(goesInto ? [{ label: text.line.nowText, icon: CornerDownRight, run: props.onNow }] : []), stop] : [];
  const own: MenuGroups = [
    [
      { label: text.line.edit, icon: Pencil, run: props.onEdit, takesFocus: true },
      ...(place > 0 ? [{ label: text.line.up, icon: ArrowUp, run: () => props.onMove(place - 1) }] : []),
      ...(place < all - 1 ? [{ label: text.line.down, icon: ArrowDown, run: () => props.onMove(place + 1) }] : []),
    ],
    [{ label: text.line.remove, icon: X, run: props.onRemove }],
  ];
  const actions = isGiven ? [first] : [first, ...own];
  const note = message.editing ? text.line.editedElsewhere : message.now && all > 1 ? text.line[message.now] : undefined;
  return (
    <WithContextMenu groups={actions}>
      <div inert={isComing} className="flex min-w-0 flex-1 items-center gap-0.5 select-none">
        {all > 1 ? <Place at={place + 1} isJoined={isJoined} onGrab={props.onGrab} /> : null}
        <button
          type="button"
          data-row
          tabIndex={tabIndex}
          aria-disabled={isGiven || undefined}
          aria-description={isGiven ? undefined : text.line.howTo}
          onClick={isGiven ? undefined : props.onEdit}
          onKeyDown={props.onKeyDown}
          className={cn(
            "flex min-h-control min-w-0 flex-1 flex-col justify-center rounded-md px-1.5 py-1 text-start",
            isGiven && "cursor-default text-soft-foreground",
          )}
        >
          <span data-words className="line-clamp-2 wrap-anywhere">
            <Words words={words} />
          </span>
          {note ? <span className="text-muted-foreground">{note}</span> : null}
        </button>
        <About message={message} />
        {message.now || (isInTheWay && !goesInto) ? null : (
          <Button
            variant="ghost"
            size="compact"
            tabIndex={tabIndex}
            onClick={props.onNow}
            aria-label={called(text.line.now)}
            title={isInTheWay ? text.line.nowText : undefined}
            // On a phone the words of the message need the room.
            className="@max-md:px-2"
          >
            {text.line.now}
          </Button>
        )}
        {isGiven ? null : (
          <span className="flex @max-md:hidden">
            <Small label={called(text.line.edit)} tip={text.line.edit} tabIndex={tabIndex} onPress={props.onEdit}>
              <Pencil />
            </Small>
            <Small label={called(text.line.remove)} tip={text.line.remove} tabIndex={tabIndex} onPress={props.onRemove}>
              <X />
            </Small>
          </span>
        )}
        <MoreButton label={called(text.line.actions)} tabIndex={tabIndex} groups={actions} className="text-muted-foreground" />
      </div>
    </WithContextMenu>
  );
}

interface SmallProps {
  /** With the message it is about, for those who listen. */
  label: string;
  tip: string;
  tabIndex?: number;
  onPress(): void;
  children: ReactNode;
}

function Small({ label, tip, tabIndex, onPress, children }: SmallProps) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={tip}
      tabIndex={tabIndex}
      onClick={onPress}
      className="text-muted-foreground [&_svg]:size-4"
    >
      {children}
    </Button>
  );
}

/** What is called with a slash stands out like code, as in the chat. */
function Words({ words }: { words: string }) {
  const call = callOf(words);
  if (!call) return words;
  return (
    <>
      <code className="rounded-sm bg-hover px-1 py-0.5 font-mono text-[0.9em]">/{call.name}</code>
      {call.rest}
    </>
  );
}

/** Which one it is, and under a mouse the grip that carries it. Those that go as one message share a line. */
export function Place({ at, isJoined, onGrab }: { at: number; isJoined: boolean; onGrab?(event: PointerEvent<HTMLElement>): void }) {
  return (
    <span className="relative flex w-5 shrink-0 @max-md:w-4 items-center justify-center self-stretch text-muted-foreground tabular-nums">
      {isJoined ? (
        <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-input group-hover/row:pointer-fine:opacity-0" />
      ) : (
        <span aria-hidden="true" className="group-hover/row:pointer-fine:opacity-0">
          {at}
        </span>
      )}
      {onGrab ? (
        <span
          data-grip
          aria-hidden="true"
          onPointerDown={onGrab}
          className="absolute inset-0 hidden cursor-grab items-center justify-center pointer-fine:flex pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100"
        >
          <GripVertical className="size-4" />
        </span>
      ) : null}
    </span>
  );
}

/** What else there is to know: files, the clock, and whom it is for when that is not everybody. */
function About({ message }: { message: Shown }) {
  const { chat, name, member } = usePeople();
  const { files = [], repeated, to, text: words } = message;
  const checker = chat.members.length > 1 ? chat.check?.by : undefined;
  const isForAll = chat.members.every(({ id }) => to.includes(id) || id === checker);
  // Without words the names of the files stand there already.
  const hasFiles = files.length > 0 && words !== "";
  if (!hasFiles && !repeated && isForAll) return null;
  return (
    <span className="flex shrink-0 items-center gap-1.5 px-1 text-muted-foreground">
      {repeated ? <AlarmClock role="img" aria-label={text.clock.said} className="size-3.5" /> : null}
      {hasFiles ? (
        <span title={files.map((file) => file.name).join(", ")} className="flex items-center gap-1 tabular-nums">
          <Paperclip aria-hidden="true" className="size-3.5" />
          <span aria-hidden="true">{files.length}</span>
          <span className="sr-only">{text.line.files(files.length)}</span>
        </span>
      ) : null}
      {isForAll
        ? null
        : to.map((id) => (
            <span key={id} title={name(id)} className="flex">
              {member(id) ? <ProviderMark provider={member(id)!.provider} /> : null}
              <span className="sr-only">{name(id)}</span>
            </span>
          ))}
    </span>
  );
}

interface HeldBackRowProps {
  words: string;
  /** Still on their way to the Mac. */
  waitsForFiles: boolean;
  /** Why it has not arrived. */
  problem?: string;
  onAgain?(): void;
  onDiscard(): void;
}

/** One that has not left this device. */
export function HeldBackRow({ words, waitsForFiles, problem, onAgain, onDiscard }: HeldBackRowProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
      <div className="min-w-0 flex-1 basis-40 px-1.5 py-1.5">
        <p className="line-clamp-2 wrap-anywhere">
          <Words words={words} />
        </p>
        {problem !== undefined ? (
          <p role="alert" className="text-danger">
            {text.line.notSent} {problem}
          </p>
        ) : waitsForFiles ? (
          <p role="status" className="text-muted-foreground">
            {text.line.waitsForFiles}
          </p>
        ) : null}
      </div>
      <span className="ms-auto flex">
        {onAgain ? (
          <Button variant="ghost" size="compact" onClick={onAgain}>
            <RotateCw />
            {text.composer.again}
          </Button>
        ) : null}
        <Small label={text.line.forOne(text.line.remove, short(words))} tip={text.line.remove} onPress={onDiscard}>
          <X />
        </Small>
      </span>
    </div>
  );
}
