import { Check, CircleQuestionMark, MessageSquare, PencilLine, Plus, RotateCw, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { ListName } from "@/api/calls";
import type { Item } from "@/api/types";
import { Button } from "@/components/ui/button";
import type { MenuGroups } from "@/components/ui/menu";
import { Tick } from "@/components/ui/tick";
import { cn } from "@/lib/cn";
import { byKeyboard } from "@/lib/opener";
import { chatAddress, isAlone, openChatWindow } from "@/lib/windows";
import { ChatMark, PlaceMark, useOrigin } from "@/overview/chat-mark";
import { type Say, useSheet } from "@/overview/context";
import { LineField } from "@/overview/line-field";
import { asOneLine, linesOf, shownLine } from "@/overview/lines";
import { Toggle } from "@/overview/plan";
import { Mark, Row } from "@/overview/row";
import { titleOf } from "@/state/chat-actions";
import { takesAlong } from "@/state/luggage";
import { text } from "@/text";

interface ItemListProps {
  list: ListName;
  items: Item[];
  /** Words that were typed and are not on the Mac yet, by line. */
  unsaved: Readonly<Record<string, string>>;
  /** What stands before a line: something to tick, a sign that it is done, or only a dot. */
  mark?: "tick" | "done" | "dot" | "question";
  /** So many are seen before the rest is asked for. Without it all are. */
  most?: number;
  /** Under the words of a line: what else can be done about it. */
  foot?(item: Item): ReactNode;
  /** These were done when the overview was written, and lie folded over the others. What is ticked since stays where it is. */
  behind?: ReadonlySet<string>;
}

const NOTHING: ReadonlySet<string> = new Set();

/** A line that is being corrected. */
interface Typing {
  item: Item;
  place: number;
  words: string;
}

/** A list one works with: tick, correct, add, take a line into a chat. */
export function ItemList({ list, items, unsaved, mark = "tick", most = Number.POSITIVE_INFINITY, foot, behind = NOTHING }: ItemListProps) {
  const { lines } = useSheet();
  const [showsAll, setShowsAll] = useState(false);
  const [showsDone, setShowsDone] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  const [typing, setTyping] = useState<Typing>();
  /** The same without waiting for the next drawing: a field that goes may still tell that it has lost the focus. */
  const now = useRef<Typing>(undefined);
  const type = (next: Typing | undefined) => {
    now.current = next;
    setTyping(next);
  };
  // A new overview may come without the line that is being corrected. It stays under the hands all the same.
  const isGone = typing !== undefined && !items.some(({ id }) => id === typing.item.id);
  const known = isGone ? items.toSpliced(typing.place, 0, typing.item) : items;
  const isPast = ({ id, done }: Item) => done && behind.has(id);
  const past = known.filter(isPast);
  const all = showsDone ? known : known.filter((item) => !isPast(item));
  // One single line is never hidden: the way to it would take as much room as the line itself.
  const isLong = all.length > most + 1;
  const shown = isLong && !showsAll ? all.slice(0, most) : all;

  /** After the line at this place has changed or gone, the hand on the keyboard goes on from there. */
  const focusNear = (place: number) => {
    if (!byKeyboard()) return;
    setTimeout(() => {
      if (document.activeElement !== document.body) return;
      const near = view.current?.querySelectorAll<HTMLElement>("[data-words]") ?? [];
      (near[Math.min(place, near.length - 1)] ?? view.current?.querySelector("textarea"))?.focus();
    });
  };

  const drop = (id: string, place: number) => {
    lines.edit({ do: "drop", id });
    focusNear(place);
  };
  const save = () => {
    if (!now.current) return;
    const { item, place, words: typed } = now.current;
    const words = asOneLine(typed);
    type(undefined);
    if (words === "") return drop(item.id, place);
    if (isGone) lines.edit({ do: "add", list, text: words });
    else if (words !== item.text) lines.edit({ do: "change", id: item.id, text: words });
    focusNear(place);
  };
  // Closing the panel is no reason to lose what is being typed in it.
  const onLeave = useRef(save);
  useEffect(() => {
    onLeave.current = save;
  });
  useEffect(() => () => onLeave.current(), []);

  return (
    <div ref={view}>
      {past.length > 0 ? (
        <Toggle isOpen={showsDone} onClick={() => setShowsDone(!showsDone)}>
          {text.overview.stepsDone(past.length)}
        </Toggle>
      ) : null}
      <ul aria-label={text.overview.lists[list]} className="empty:hidden">
        {shown.map((item, place) =>
          unsaved[item.id] !== undefined ? (
            <Unsaved key={item.id} item={item} problem={unsaved[item.id]!} />
          ) : (
            <Line
              key={item.id}
              item={item}
              mark={mark}
              foot={foot?.(item)}
              onEdit={() => type({ item, place, words: item.text })}
              onDrop={() => drop(item.id, place)}
            >
              {typing?.item.id === item.id ? (
                <LineField
                  label={text.overview.edit}
                  value={typing.words}
                  autoFocus
                  onChange={(words) => type({ ...typing, words })}
                  onEnter={save}
                  onEscape={() => {
                    type(undefined);
                    focusNear(place);
                  }}
                  onBlur={save}
                />
              ) : undefined}
            </Line>
          ),
        )}
      </ul>
      {isLong ? (
        <Toggle isOpen={showsAll} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? text.overview.less : text.overview.stepsMore(all.length - most)}
        </Toggle>
      ) : null}
      {list in text.overview.add ? <Add list={list as keyof typeof text.overview.add} /> : null}
    </div>
  );
}

interface LineProps {
  item: Item;
  mark: NonNullable<ItemListProps["mark"]>;
  onEdit(): void;
  onDrop(): void;
  /** The field, while the line is being corrected. */
  children?: ReactNode;
  foot?: ReactNode;
}

const signs = {
  done: <Check aria-hidden="true" className="text-success" />,
  dot: <span className="size-1 rounded-full bg-muted-foreground" />,
  question: <CircleQuestionMark aria-hidden="true" className="text-warning" />,
};

function Line({ item, mark, onEdit, onDrop, children, foot }: LineProps) {
  const { lines, say, goTo } = useSheet();
  const [, navigate] = useLocation();
  const origin = useOrigin(item.chat);
  const shown = shownLine(item.text);
  const words = text.overview;

  const goThere = (chatId: string) => (isAlone() ? openChatWindow(chatId) : navigate(chatAddress(chatId)));
  const groups: MenuGroups = [
    [
      ...(say ? [{ label: say.label, icon: say.icon, run: () => say.run(item.text), takesFocus: true }] : []),
      ...(origin
        ? [{ label: words.openChat(titleOf(origin)), icon: MessageSquare, run: () => goThere(origin.id) }]
        : []),
      ...(goTo && item.from !== undefined
        ? [{ label: words.inChat, icon: MessageSquare, run: () => goTo(item.from!) }]
        : []),
      { label: words.edit, icon: PencilLine, run: onEdit, takesFocus: true },
    ],
    [{ label: words.drop, icon: X, run: onDrop }],
  ];

  return (
    <Row
      mark={
        mark === "tick" ? (
          <Tick on={item.done} label={shown} onChange={(done) => lines.edit({ do: "change", id: item.id, done })} />
        ) : (
          signs[mark]
        )
      }
      // What has a field of its own is answered there, and the words of a question are not to be covered.
      tool={say && !children && !foot ? <SayButton say={say} words={item.text} /> : undefined}
      menu={children ? undefined : { label: words.lineActions(shown), groups }}
      foot={foot}
    >
      {children ?? (
        <p className="wrap-anywhere">
          {/* No button of the browser breaks its lines like words, and the mark has to follow the last of them */}
          <span
            role="button"
            tabIndex={0}
            data-words
            title={words.edit}
            onClick={onEdit}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onEdit();
            }}
            className={cn("cursor-text rounded-sm", mark === "tick" && item.done && "text-muted-foreground line-through")}
          >
            {shown}
          </span>
          <ChatMark chatId={item.chat} />
          <PlaceMark seq={item.from} words={shown} />
        </p>
      )}
    </Row>
  );
}

interface SayButtonProps {
  /** Missing where there is nobody to say anything to. */
  say: Say | undefined;
  words: string;
  /** What they are about, if they do not say it by themselves. */
  about?: string;
}

/** Takes words into the chat, or wherever they go from this place. */
export function SayButton({ say, words, about = shownLine(words) }: SayButtonProps) {
  if (!say) return null;
  return (
    <button
      type="button"
      aria-label={`${say.label}: ${about}`}
      onClick={() => say.run(words)}
      className="h-6 rounded-md px-2 text-small font-medium text-soft-foreground hover:bg-hover hover:text-foreground"
    >
      {say.label}
    </button>
  );
}

/** Words that the Mac has not taken stay where they were typed, until they are sent again or given up. */
function Unsaved({ item, problem }: { item: Item; problem: string }) {
  const { lines } = useSheet();
  const words = text.overview;
  const shown = shownLine(item.text);
  const actions = [
    { label: text.common.retry, icon: RotateCw, run: () => lines.saveAgain(item.id) },
    { label: words.giveUp, icon: X, run: () => lines.forgetUnsaved(item.id) },
  ];
  return (
    <Row mark={<span className="size-1.5 rounded-full bg-danger-mark" />} isAlive={false}>
      <p className="wrap-anywhere">{shown}</p>
      <div className="flex items-center">
        <p role="alert" className="min-w-0 flex-1 text-danger">
          {words.notSaved(problem)}
        </p>
        {actions.map(({ label, icon: Icon, run }) => (
          <Button
            key={label}
            variant="ghost"
            size="icon"
            title={label}
            aria-label={`${label}: ${shown}`}
            onClick={run}
            className="size-7 pointer-coarse:size-control [&_svg]:size-3.5"
          >
            <Icon />
          </Button>
        ))}
      </div>
    </Row>
  );
}

/** Words that were begun and not ended, by overview and list. A panel that is closed for a moment does not lose them. */
const begun: Map<string, string> = new Map(takesAlong("lines", () => [...begun]));

/** The field at the end of a list. Every line that is typed or pasted becomes one of the list. */
function Add({ list }: { list: keyof typeof text.overview.add }) {
  const { lines } = useSheet();
  const place = `${lines.id} ${list}`;
  const name = text.overview.add[list];
  const [words, setWords] = useState(() => begun.get(place) ?? "");
  const write = (next: string) => {
    setWords(next);
    if (next) begun.set(place, next);
    else begun.delete(place);
  };
  const add = () => {
    for (const line of linesOf(words)) lines.edit({ do: "add", list, text: line });
    write("");
  };
  return (
    <label data-kept className="-mx-2 flex cursor-text gap-2 rounded-md px-2 py-1 text-muted-foreground transition-colors duration-150 focus-within:bg-hover hover:bg-hover pointer-coarse:py-3.25">
      <Mark>
        <Plus aria-hidden="true" />
      </Mark>
      <span className="min-w-0 flex-1 text-foreground">
        <LineField
          label={name}
          placeholder={name}
          value={words}
          onChange={write}
          onEnter={add}
          onEscape={() => write("")}
          onBlur={add}
        />
      </span>
    </label>
  );
}
