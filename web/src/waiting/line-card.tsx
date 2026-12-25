import { Check } from "lucide-react";
import { type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { Waiting } from "@/api/types";
import { Button } from "@/components/ui/button";
import { way } from "@/files/files";
import { cn } from "@/lib/cn";
import { TOUCH, useNow } from "@/lib/hooks";
import { clock, moment, span } from "@/lib/time";
import type { Outgoing } from "@/state/outbox";
import { discard, sendAgain } from "@/state/send";
import { setSettings, useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { goOn, keepWords, moveTo, sayAtOnce, stopFor, takeAway } from "./actions";
import { type Editing, edit, useEditing } from "./editing";
import { LineEditor } from "./line-editor";
import { HeldBackRow, LineRow, Place, type Shown } from "./line-row";
import { useOutgoing } from "./use-outgoing";
import { useSort } from "./use-sort";
import { asMessages, inTheWay, isAnyFree, type Reason, reasonOf } from "./waiting";

const NONE: Waiting[] = [];

/** A setting that the Mac reads as well: all that waits goes as one message. */
const TOGETHER = "together";
const isTogether = (value: unknown) => value === TOGETHER;

/** Those that are on the Mac already. With the others nothing can be done yet. */
const rowsOf = (list: HTMLElement | null) => [...(list?.querySelectorAll<HTMLElement>("[data-waiting] [data-row]") ?? [])];

/** What was sent while somebody is at work, over the field. `onLeave`: the field gets the focus back. */
export function useLine(onLeave: () => void) {
  const { chat } = usePeople();
  const { inLine } = useOutgoing(chat);
  const line = chat.line ?? NONE;
  // Here and not in the card, which goes with the last message: what was being written for that one is not lost then.
  const editing = useEditing(chat.id, line);
  const list = useRef<HTMLOListElement>(null);
  const isShown = line.length + inLine.length > 0;
  return {
    /** What could be said next is not offered then. */
    isShown,
    /** Right above the field. */
    card: (
      <>
        <p role="status" className="sr-only">
          {isShown ? text.line.count(line.length + inLine.length) : null}
        </p>
        {isShown ? <LineCard line={line} coming={inLine} editing={editing} list={list} onLeave={onLeave} /> : null}
      </>
    ),
    /** An arrow up from the empty field leads to the last one. True when the key has done that. */
    onKey(event: KeyboardEvent): boolean {
      const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
      const last = rowsOf(list.current).at(-1);
      if (!last || key !== "ArrowUp" || metaKey || ctrlKey || altKey || shiftKey) return false;
      event.preventDefault();
      last.focus();
      return true;
    },
  };
}

interface LineCardProps {
  line: Waiting[];
  /** On their way to the Mac. They come after the others. */
  coming: Outgoing[];
  /** One of them, on this page. */
  editing?: Editing;
  list: RefObject<HTMLOListElement | null>;
  onLeave(): void;
}

function LineCard({ line, coming, editing, list, onLeave }: LineCardProps) {
  const { chat } = usePeople();
  const together = useSetting("line", isTogether);
  const [current, setCurrent] = useState<string>();
  const [told, setTold] = useState("");
  const { carried, grab } = useSort(list, line.map(({ id }) => id).join(), (id, place) => void moveTo(chat.id, id, place));
  useNewestInSight(list, line.length + coming.length, coming.map(({ status }) => status).join());

  const all: Shown[] = [...line, ...coming.map((message) => ({ ...message, now: message.now ? ("given" as const) : undefined }))];
  // What the running work has already waits for its next step, and the others for the end of it.
  const first = line.find(({ now }) => now !== "given") ?? line[0] ?? all[0]!;
  const messages = asMessages(all, together);
  const isJoined = (place: number) => messages.indexOf(messages[place]!) !== messages.lastIndexOf(messages[place]!);
  const reached = line.some(({ id }) => id === current) ? current : line[0]?.id;

  const open = ({ id, text: words }: Waiting) => {
    const changed = editing?.words.trim();
    // Whoever goes on to the next one is done with this one.
    if (editing && changed && changed !== editing.was.trim()) void keepWords(chat.id, editing.id, changed);
    edit(chat.id, { id, words, was: words });
  };
  /** On a phone the keyboard goes with the message it was there for. */
  const closed = () => {
    if (!matchMedia(TOUCH).matches) onLeave();
  };
  const move = (id: string, place: number) => {
    if (place < 0 || place >= line.length) return;
    void moveTo(chat.id, id, place);
    setTold(text.line.movedTo(place + 1, line.length));
  };
  /** The next one takes its place, also for the focus. */
  const remove = (id: string, place: number) => {
    const next = line[place + 1] ?? line[place - 1];
    void takeAway(chat.id, id);
    setCurrent(next?.id);
    requestAnimationFrame(() => {
      const row = list.current?.querySelector<HTMLElement>(`[data-waiting="${next?.id}"] [data-row]`);
      if (row) row.focus();
      else onLeave();
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, id: string, place: number) => {
    const { key, altKey, metaKey, ctrlKey } = event;
    if (metaKey || ctrlKey) return;
    const step = { ArrowUp: -1, ArrowDown: 1 }[key];
    // What the program has already stays where it is.
    const isFixed = line[place]?.now === "given" && (altKey || key === "Delete" || key === "Backspace");
    if (isFixed) return event.preventDefault();
    if (step && altKey) move(id, place + step);
    else if (step) {
      const next = rowsOf(list.current)[place + step];
      if (next) next.focus();
      else if (step > 0) onLeave();
    } else if (key === "Delete" || key === "Backspace") remove(id, place);
    else if (key === "Escape") onLeave();
    else {
      // The field takes the letter itself, as if it had had the focus all the time. A space presses the row.
      if (key.length === 1 && key !== " ") onLeave();
      return;
    }
    event.preventDefault();
  };

  return (
    <section
      aria-label={text.line.label}
      // Under the edge of the field, so that the two are seen as one thing. The list ends where the field begins.
      className="@container mx-2 -mb-4 flex animate-fade-in flex-col rounded-t-2xl border border-b-0 bg-sunken px-1.5 pt-1 pb-2 text-small md:mx-3"
    >
      <Head
        first={first}
        isComing={line.length === 0}
        isStuck={line.length === 0 && coming.every(({ status }) => status === "failed")}
        count={all.filter(({ now }) => now !== "given").length || 1}
        together={together}
        goAsOne={messages.at(-1) === 0}
        isEdited={editing !== undefined}
      />
      <ol
        ref={list}
        className={cn(
          "quiet-scrollbar shade-around relative flex flex-col overflow-y-auto overscroll-contain",
          // The ring of what has the focus would be cut at the edge.
          "[&_:focus-visible]:-outline-offset-2",
          editing ? "max-h-composer" : "max-h-28 md:max-h-36 keyboard:max-h-14",
        )}
      >
        {line.map((message, place) => {
          const { id } = message;
          return (
            <li
              key={id}
              data-waiting={id}
              onFocus={() => setCurrent(id)}
              className={cn(
                "group/row flex min-h-control shrink-0 items-center rounded-lg",
                carried === id && "relative z-1 bg-raised shadow-soft",
                carried !== undefined && carried !== id && "transition-transform duration-150 motion-reduce:transition-none",
              )}
            >
              {editing?.id === id ? (
                <>
                  {/* The words stay where they were */}
                  {all.length > 1 ? <Place at={place + 1} isJoined={isJoined(place)} /> : null}
                  <LineEditor chatId={chat.id} editing={editing} hasFiles={(message.files?.length ?? 0) > 0} onDone={closed} />
                </>
              ) : (
                <LineRow
                  message={message}
                  place={place}
                  all={all.length}
                  isJoined={isJoined(place)}
                  isCurrent={reached === id}
                  isInTheWay={inTheWay(chat, message.to).length > 0}
                  isComing={false}
                  onNow={() => void sayAtOnce(chat.id, id, !isAnyFree(chat, message.to))}
                  onStop={() => void stopFor(chat.id, id)}
                  onEdit={() => open(message)}
                  onMove={(to) => move(id, to)}
                  onRemove={() => remove(id, place)}
                  onGrab={line.length > 1 && message.now !== "given" ? (event) => grab(event, id) : undefined}
                  onKeyDown={(event) => onKeyDown(event, id, place)}
                />
              )}
            </li>
          );
        })}
        {coming.map((message, place) => (
          <li key={message.key} className="group/row flex min-h-control shrink-0 items-center rounded-lg">
            <Coming
              message={message}
              shown={all[line.length + place]!}
              place={line.length + place}
              all={all.length}
              isJoined={isJoined(line.length + place)}
            />
          </li>
        ))}
      </ol>
      <p role="status" className="sr-only">
        {told}
      </p>
    </section>
  );
}

/**
 * What the person has just sent is seen, also when a word comes to it why it has not left. Whoever opens the chat sees whose
 * turn it is. `states`: how those are that are on their way.
 */
function useNewestInSight(list: RefObject<HTMLElement | null>, count: number, states: string) {
  const before = useRef({ count, states });
  useLayoutEffect(() => {
    const { current } = before;
    if (count > current.count || (states !== "" && states !== current.states)) list.current?.scrollTo({ top: list.current.scrollHeight });
    before.current = { count, states };
  }, [list, count, states]);
}

interface HeadProps {
  /** Whose turn it is. */
  first: Pick<Waiting, "to" | "editing" | "first" | "now">;
  /** The Mac does not have it yet, and what goes before it is on its way as well. */
  isComing: boolean;
  /** Not one of them has left this device. */
  isStuck: boolean;
  count: number;
  together: boolean;
  /** All of them in one message. */
  goAsOne: boolean;
  /** One of them, on this page. */
  isEdited: boolean;
}

function Head({ first, isComing, isStuck, count, together, goAsOne, isEdited }: HeadProps) {
  const { chat, name } = usePeople();
  const now = useNow();
  const reason = reasonOf(chat, first);
  const how = count === 1 ? "one" : goAsOne ? "asOne" : "inTurn";
  const isStill = reason.why === "stopped" || reason.why === "failed" || reason.why === "limit";
  const words = () => {
    if (isEdited) return text.line.editing;
    if (isStuck) return text.line.notLeft;
    // Its turn comes right after what is on its way as well.
    if (isComing && reason.why === "nothing") return text.files.follows;
    return headOf(reason, how, (ids) => ids.map(name), now);
  };
  return (
    <div className="flex min-h-control flex-wrap items-center gap-x-1 ps-1.5">
      <p className="min-w-0 flex-1 basis-40 py-1 text-muted-foreground">{words()}</p>
      <div className="ms-auto flex flex-wrap items-center justify-end gap-1">
        {isStill ? (
          // Before the limit is back the next try would only end as the last one.
          <Button variant={reason.why === "limit" ? "ghost" : "secondary"} size="compact" onClick={() => void goOn(chat.id)}>
            {reason.why === "limit" ? text.line.goOnNow : text.line.goOn}
          </Button>
        ) : null}
        {reason.why === "limit" ? (
          <Button variant={reason.goesOn ? "ghost" : "secondary"} size="compact" onClick={() => void goOn(chat.id, true)}>
            {reason.goesOn ? text.line.callOff : goOnWhen(reason.until, now)}
          </Button>
        ) : null}
        {count > 1 && reason.why !== "limit" ? (
          <Button
            variant="ghost"
            size="compact"
            aria-pressed={together}
            title={text.line.togetherText}
            onClick={() => void setSettings({ line: together ? null : TOGETHER })}
            className={cn(together && "text-foreground", isStill && "@max-md:hidden")}
          >
            {together ? <Check /> : null}
            {text.line.together}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** So far ahead the time of the day says enough. */
const SOON = 20 * 3_600_000;

const goOnWhen = (until: string, now: number) =>
  Date.parse(until) - now < SOON ? text.line.goOnAt(clock(until)) : text.line.goOnThen(moment(until, now));

/** What the line waits for, in a sentence. */
export function headOf(reason: Reason, how: "one" | "inTurn" | "asOne", names: (ids: string[]) => string[], now: number): string {
  const { line } = text;
  switch (reason.why) {
    case "work":
      return line[how](names(reason.members));
    case "check":
      return { one: line.oneChecked, inTurn: line.inTurnChecked, asOne: line.asOneChecked }[how];
    case "ask":
      return line.asks(names(reason.members));
    case "stopping":
      return line.stopping(names(reason.members));
    case "given":
      return line.reads(names(reason.members));
    case "stopped":
      return line.stopped(names(reason.members));
    case "failed":
      return line.failed(names(reason.members));
    case "limit": {
      const left = span(Math.max(0, Date.parse(reason.until) - now));
      return reason.goesOn ? line.goesOn(left) : line.limit(names(reason.members), left);
    }
    case "editing":
      return line.waitsForEdit;
    case "nothing":
      return text.composer.sending;
  }
}

const nothing = () => {};

interface ComingProps {
  message: Outgoing;
  /** As it will stand there. */
  shown: Shown;
  place: number;
  all: number;
  isJoined: boolean;
}

function Coming({ message, shown, place, all, isJoined }: ComingProps) {
  const { key, text: words, files, status, problem } = message;
  const going = useStore(way.held, (held) => held[key]?.files);
  const names = (files ?? going ?? []).map(({ name }) => name).join(", ");
  if (status === "failed" || status === "away" || going?.length) {
    return (
      <HeldBackRow
        words={words || names}
        waits={status === "away" ? text.composer.away : status === "waiting" ? text.line.waitsForFiles : undefined}
        problem={status === "failed" ? (problem ?? "") : undefined}
        onAgain={status === "failed" ? () => void sendAgain(message) : undefined}
        onDiscard={() => discard(key)}
      />
    );
  }
  return (
    <LineRow
      message={shown}
      place={place}
      all={all}
      isJoined={isJoined}
      isCurrent={false}
      isInTheWay
      isComing
      onNow={nothing}
      onStop={nothing}
      onEdit={nothing}
      onMove={nothing}
      onRemove={nothing}
      onKeyDown={nothing}
    />
  );
}
