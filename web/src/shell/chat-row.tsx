import {
  AlarmClock,
  AppWindow,
  Archive,
  ArchiveRestore,
  Eraser,
  FolderInput,
  ListChecks,
  PencilLine,
  Pin,
  PinOff,
  Play,
  Square,
  SquareTerminal,
  Trash2,
  Undo2,
} from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useRoute } from "wouter";
import type { Chat, Repeat } from "@/api/types";
import { Bystander, ChoiceRow } from "@/choosing/choice-row";
import { begin, reach, useChoosing, type Where } from "@/choosing/state";
import { actionsFor, useChosen } from "@/choosing/use-chosen";
import { BegunMark, useBegun } from "@/begun/begun-mark";
import { ChatLink } from "@/components/chat-link";
import { StatusSlot, statusWords, useStatus } from "@/components/chat-status";
import { ProviderMark } from "@/components/provider-mark";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { Tip } from "@/components/ui/tooltip";
import { checking, daysLeft, headsOf, placeOf, waiting, working } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { TOUCH, useMedia, WIDE } from "@/lib/hooks";
import { shortName } from "@/lib/names";
import { byKeyboard } from "@/lib/opener";
import type { Status } from "@/lib/status";
import { shortAgo } from "@/lib/time";
import { isElsewhere } from "@/macs/mark";
import { openChatWindow } from "@/lib/windows";
import { useStands } from "@/overview/brief";
import { goBackToTerminal } from "@/sessions/to-terminal";
import { pinChat, useIsPinned } from "@/state/apart";
import { archive, ask, atWork, remove, restore, stopAll, titleOf } from "@/state/chat-actions";
import { RepeatMark } from "@/clock/repeat-mark";
import { ruleWords, shortWhen, whenWords } from "@/clock/rule";
import { RunButton, runsOf } from "@/clock/run";
import { repeatsIn } from "@/clock/times";
import { askToRepeat } from "@/clock/wish";
import { useData } from "@/state/data";
import { text } from "@/text";
import { takeChats } from "@/tree/drag";

/** What can be done with a chat, wherever it is shown. `where`: a list in which many can be chosen at once. */
export function useChatMenu(chat: Chat, where?: Where): MenuGroups {
  // A phone has no windows to put side by side.
  const windows = useMedia(WIDE);
  const isPinned = useIsPinned(chat.id);
  const repeats = useData((data) => data.repeats);
  return useMemo(() => {
    const words = text.actions;
    const several = where ? [{ label: text.choosing.begin, icon: ListChecks, run: () => begin(where, chat.id), takesFocus: true }] : [];
    if (placeOf(chat) === "trash") {
      return [
        [{ label: words.restore, icon: Undo2, run: () => void restore(chat) }, ...several],
        [{ label: words.erase, icon: Eraser, run: () => ask({ kind: "erase", chat }), danger: true }],
      ];
    }
    const inWindow = { label: text.windows.open, icon: AppWindow, run: () => openChatWindow(chat.id) };
    const pinning = isPinned
      ? { label: words.unpin, icon: PinOff, run: () => pinChat(chat.id, false) }
      : { label: words.pin, icon: Pin, run: () => pinChat(chat.id, true) };
    const stopping = atWork(chat).length > 0 ? [{ label: words.stop, icon: Square, run: () => stopAll(chat) }] : [];
    // Its name, its place and its end are decided on the Mac where it lives. Where it stands here is ours.
    if (isElsewhere(chat.id)) return [stopping, [...(windows ? [inWindow] : []), pinning]];
    return [
      stopping,
      // From the archive nothing is said by itself, and by hand neither.
      chat.archived ? [] : runsOf(repeats.filter(({ chatId }) => chatId === chat.id)),
      [
        ...(windows ? [inWindow] : []),
        { label: words.rename, icon: PencilLine, run: () => ask({ kind: "rename", chat }) },
        { label: text.move.menu, icon: FolderInput, run: () => ask({ kind: "move", chats: [chat] }) },
        ...(chat.archived ? [] : [pinning, { label: text.clock.action, icon: AlarmClock, run: () => askToRepeat({ chatId: chat.id }) }]),
        chat.archived
          ? { label: words.unarchive, icon: ArchiveRestore, run: () => void archive(chat, false) }
          : { label: words.archive, icon: Archive, run: () => void archive(chat, true) },
        ...several,
      ],
      chat.members.map((member) => {
        const name = shortName(member, chat.members);
        const isAlone = chat.members.length === 1;
        const label = isAlone ? text.sessions.back : text.sessions.backOf(name);
        return { label, icon: SquareTerminal, run: () => void goBackToTerminal(member.id, name, isAlone) };
      }),
      [{ label: words.remove, icon: Trash2, run: () => void remove(chat), danger: true }],
    ];
  }, [chat, windows, where, isPinned, repeats]);
}

/**
 * A row may go from under the focus: into the archive, or up among those that wait for the person. The focus follows
 * the chat when it is still in the list, and otherwise goes to the next one. After a finger or a mouse there is no
 * focus to be seen, and a ring around the next chat would only look like a choice.
 */
export function useKeptFocus(id: string, name: "data-chat" | "data-session" = "data-chat") {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = row.current;
    return () => {
      const list = element?.closest("[data-chats]");
      if (!list || !byKeyboard() || !element?.contains(document.activeElement)) return;
      const rows = [...list.querySelectorAll("[data-chat], [data-session]")];
      const place = rows.indexOf(element);
      const nearest = [...rows.slice(place + 1), ...rows.slice(0, place).reverse()];
      setTimeout(() => {
        const same = list.querySelector(`[${name}="${CSS.escape(id)}"]`);
        const next = same ?? nearest.find(({ isConnected }) => isConnected);
        next?.querySelector<HTMLElement>("a, button")?.focus();
      });
    };
  }, [id, name]);
  return { ref: row, [name]: id };
}

/** Of a row in a list where many are being chosen the menu is about all of them, as soon as it is one of them. */
function useRowMenu(chat: Chat, where: Where) {
  const choosing = useChoosing(where);
  const chosen = useChosen(choosing);
  const own = useChatMenu(chat, where);
  const isOneOfThem = choosing?.ids.includes(chat.id) === true;
  const menu = useMemo(() => (isOneOfThem ? [actionsFor(chosen)] : own), [isOneOfThem, chosen, own]);
  /** Whatever is dragged takes the others along. */
  const taken = isOneOfThem ? choosing.ids : [chat.id];
  const isThere = isElsewhere(chat.id);
  // Under a finger a long press opens the menu, and a row that can be dragged would be lifted instead.
  const isDraggable = !useMedia(TOUCH) && !isThere;
  return { choosing, menu, taken, isDraggable, isThere };
}

/** With Shift nobody opens a chat: they choose from one to the other. */
const withShift = (where: Where, chatId: string) => (event: MouseEvent) => {
  if (!event.shiftKey || isElsewhere(chatId)) return;
  event.preventDefault();
  reach(where, event.currentTarget, chatId);
};

/** Who is in the chat, or who waits or works there right now. */
export function peopleOf(chat: Chat): string {
  const names = (list: Chat["members"]) => list.map((member) => shortName(member, chat.members));
  const [asking, busy] = [waiting(chat), working(chat)];
  if (asking.length > 0) return text.chats.waiting(names(asking));
  const checker = checking(chat);
  if (checker) return text.check.chip(shortName(checker, chat.members));
  if (busy.length > 0) return text.chats.working(names(busy));
  return chat.members.length > 0 ? text.common.names(names(chat.members)) : text.chats.nobody;
}

/** The dots come with the mouse and with the focus. A finger has nothing to hover with, so there they always stay. */
const shy = cn(
  "opacity-0 transition-opacity duration-150 pointer-coarse:opacity-100 data-[state=open]:opacity-100",
  "group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100",
);

/** What stands where the dots come. It gives them its place and takes it back when their menu is closed. */
const yields = cn(
  "transition-opacity duration-150 pointer-fine:group-hover/row:opacity-0",
  "pointer-fine:group-has-[:focus-visible]/row:opacity-0 group-has-[button[data-state=open]]/row:opacity-0",
);

/** What a line of a list of chats looks like, also when it is no chat yet. */
export const chatRow = cn(
  "group/row relative flex min-w-0 items-center rounded-lg transition-colors duration-150",
  "hover:bg-hover has-[[aria-current=page]]:bg-selected has-[[data-state=open]]:bg-hover",
);

interface ChatRowProps {
  chat: Chat;
  now: number;
  project?: string;
  /** It is news, so it says in any case where it stands. */
  isNews?: boolean;
  /** It stands among those where the clock speaks, so it says when that is and not when something last happened. */
  byClock?: boolean;
}

const NOTHING: Repeat[] = [];

/** What the clock says in a chat, the next one first. */
function useRepeats({ id }: Chat, isWanted?: boolean): Repeat[] {
  const repeats = useData((data) => data.repeats);
  return useMemo(() => (isWanted ? repeatsIn(repeats, id) : NOTHING), [repeats, id, isWanted]);
}

/** Runs what the clock would say. Where there are several, it is chosen which. */
function RunNow({ repeats, className }: { repeats: Repeat[]; className?: string }) {
  const [first, second] = repeats;
  if (!first) return null;
  if (!second) return <RunButton repeat={first} className={cn("[&_svg]:size-4", className)} />;
  return <MoreButton label={text.clock.now} icon={Play} groups={[runsOf(repeats)]} className={className} />;
}

/** "По будням в 09:30: прогони тесты". */
const planOf = ({ rule, text: said }: Repeat) => `${ruleWords(rule)}: ${said}`;

function NextTime({ repeat: { next }, now }: { repeat: Repeat; now: number }) {
  if (!next) return null;
  const at = Date.parse(next);
  return (
    <>
      <span className="sr-only">{text.clock.next(whenWords(at, now))}</span>
      <span aria-hidden="true">{shortWhen(at, now)}</span>
    </>
  );
}

/** What is said of a chat that is news. Something has ended since the last line, so while another is written that one is not said. */
function useNews(chat: Chat, stands: string | undefined): string | undefined {
  const making = useData((data) => data.briefs[chat.id]?.making);
  return making ? text.overview.chat.reading : stands;
}

/**
 * One line in the sidebar. A chat that waits for the person gets a second one, and one that has ended while the person was away.
 * Of the others the second line comes with a pointer at rest.
 */
export function DenseChatRow({ chat, now, project, isNews, byClock }: ChatRowProps) {
  const [active] = useRoute(`/chat/${chat.id}`);
  const { choosing, menu, taken, isDraggable, isThere } = useRowMenu(chat, "sidebar");
  const status = useStatus(chat);
  const kept = useKeptFocus(chat.id);
  const stands = useStands(chat, status);
  const waits = status === "waits";
  const loud = waits || status === "unread" || status === "failed";
  const news = useNews(chat, stands);
  const begun = useBegun(chat.id);
  // Until it is written the place is kept, and says where the chat is from.
  const second = waits ? peopleOf(chat) : isNews ? (news ?? project) : undefined;
  const repeats = useRepeats(chat, byClock);
  const [next] = repeats;
  // Opened with the keys, from the search or by a notice, its row may lie past the edge of the list.
  useEffect(() => {
    if (active) kept.ref.current?.scrollIntoView({ block: "nearest" });
  }, [active, kept.ref]);
  const line = cn("flex min-w-0 flex-1 gap-2 rounded-lg px-2 text-small", second ? "items-start py-1.5" : "min-h-row items-center");
  const words = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn("truncate", loud ? "font-medium" : !active && "text-soft-foreground")}>{titleOf(chat)}</span>
          {next ? null : <RepeatMark chatId={chat.id} />}
          <BegunMark place={chat.id} isTold />
        </span>
        {second ? <span className={cn("truncate", waits ? "text-warning" : "text-muted-foreground")}>{second}</span> : null}
        <Unseen chat={chat} status={status} />
        {project && second !== project ? <span className="sr-only">{project}</span> : null}
      </span>
      <time
        dateTime={next?.next ?? chat.updatedAt}
        className={cn(
          "shrink-0 text-label text-muted-foreground tabular-nums",
          // Two buttons come there with the mouse.
          next && "pointer-fine:min-w-14 pointer-fine:text-end",
          !choosing && yields,
        )}
      >
        {next ? <NextTime repeat={next} now={now} /> : shortAgo(chat.updatedAt, now)}
      </time>
    </>
  );
  return (
    <WithContextMenu groups={menu}>
      <div {...kept} draggable={isDraggable} onDragStart={(event) => takeChats(event, taken)} className={cn(chatRow, "scroll-mt-10 scroll-mb-10")}>
        {choosing && isThere ? (
          <Bystander className={line}>{words}</Bystander>
        ) : choosing ? (
          <ChoiceRow where="sidebar" choosing={choosing} chatId={chat.id} className={line}>
            {words}
          </ChoiceRow>
        ) : (
          <>
            <Tip label={titleOf(chat)} more={next ? planOf(next) : (begun ?? stands ?? peopleOf(chat))} side="right" inRow>
              <ChatLink
                chatId={chat.id}
                aria-current={active ? "page" : undefined}
                onClick={withShift("sidebar", chat.id)}
                className={cn(line, "pointer-coarse:pe-12")}
              >
                <StatusSlot status={status} {...headsOf(chat)} className={cn(second && "mt-0.5")} />
                {words}
              </ChatLink>
            </Tip>
            {/* Under a finger there is room for one, and in its menu this comes first */}
            <RunNow repeats={repeats} className={cn("absolute end-7.5 top-1/2 size-7 -translate-y-1/2 pointer-coarse:hidden", shy)} />
            <MoreButton
              label={text.actions.label(titleOf(chat))}
              groups={menu}
              className={cn("absolute end-0.5 top-1/2 size-7 -translate-y-1/2 pointer-coarse:size-control", shy)}
            />
          </>
        )}
      </div>
    </WithContextMenu>
  );
}

/** The picture at the left, in words. */
function Unseen({ chat, status }: { chat: Chat; status: Status }) {
  const words = statusWords(chat, status);
  return words ? <span className="sr-only">{words}</span> : null;
}

/** On a page of its own: where the chat stands or who is in it, and when something last happened there. */
export function ChatRow({ chat, now, project, isNews, byClock }: ChatRowProps) {
  const { choosing, menu, taken, isDraggable, isThere } = useRowMenu(chat, "page");
  const status = useStatus(chat);
  const kept = useKeptFocus(chat.id);
  const stands = useStands(chat, status);
  const news = useNews(chat, stands);
  const waits = status === "waits";
  // Who waits comes first. Then what was begun and not sent: nothing else here tells of it, and who works is seen at the left.
  const begun = useBegun(chat.id);
  const repeats = useRepeats(chat, byClock);
  const [next] = repeats;
  const line = next ? planOf(next) : (begun ?? stands);
  const words = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn("truncate", status === "quiet" ? "text-foreground" : "font-medium")}>{titleOf(chat)}</span>
          {next ? null : <RepeatMark chatId={chat.id} />}
          {/* The line below is taken by something that comes first */}
          {waits || isNews || next ? <BegunMark place={chat.id} /> : null}
        </span>
        {isNews ? (
          // On a phone there is room for two lines from the beginning, so nothing moves when the words come.
          <span className="line-clamp-2 text-small text-soft-foreground wrap-anywhere max-sm:min-h-[2lh]">
            {project ? <span className="me-2 text-muted-foreground">{project}</span> : null}
            {news ?? peopleOf(chat)}
          </span>
        ) : (
          <span className="flex min-w-0 gap-2 text-small text-muted-foreground">
            {/* Who waits must be read. Otherwise the marks at the right say who, and the place comes first. */}
            <span className={cn("truncate", waits && "max-w-full shrink-0 text-warning")}>
              {waits ? peopleOf(chat) : (line ?? peopleOf(chat))}
            </span>
            {project ? (
              <span className={cn("truncate", !waits && "shrink-0", line ? "max-w-1/3" : !waits && "max-w-2/3")}>{project}</span>
            ) : null}
          </span>
        )}
        {status === "works" ? null : <Unseen chat={chat} status={status} />}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5">
        <time dateTime={next?.next ?? chat.updatedAt} className="text-small text-muted-foreground tabular-nums">
          {next ? <NextTime repeat={next} now={now} /> : shortAgo(chat.updatedAt, now)}
        </time>
        <span className="flex items-center gap-1">
          {chat.members.map(({ id, provider }) => (
            <ProviderMark key={id} provider={provider} className="size-3.5" />
          ))}
        </span>
      </span>
    </>
  );
  return (
    <WithContextMenu groups={menu}>
      <div {...kept} draggable={isDraggable && choosing !== null} onDragStart={(event) => takeChats(event, taken)} className={chatRow}>
        {choosing && isThere ? (
          <Bystander className="flex min-w-0 flex-1 gap-2.5 px-2 py-2">{words}</Bystander>
        ) : choosing ? (
          <ChoiceRow where="page" choosing={choosing} chatId={chat.id} className="flex min-w-0 flex-1 gap-2.5 rounded-lg px-2 py-2">
            {words}
          </ChoiceRow>
        ) : (
          <>
            <ChatLink chatId={chat.id} onClick={withShift("page", chat.id)} className="flex min-w-0 flex-1 gap-2.5 rounded-lg py-2 ps-2">
              <StatusSlot status={status} {...headsOf(chat)} className="mt-1.25" />
              {words}
            </ChatLink>
            {/* Always in sight: it is what one comes for */}
            <RunNow repeats={repeats} />
            <MoreButton label={text.actions.label(titleOf(chat))} groups={menu} className={shy} />
          </>
        )}
      </div>
    </WithContextMenu>
  );
}

/** In the trash there are only two things to do, so both are in sight. */
export function TrashRow({ chat, now, children }: ChatRowProps & { children: ReactNode }) {
  const { choosing, menu } = useRowMenu(chat, "page");
  const kept = useKeptFocus(chat.id);
  const words = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate font-medium text-soft-foreground">{titleOf(chat)}</span>
      <span className="truncate text-small text-muted-foreground tabular-nums">{erasedWhen(chat, now)}</span>
    </span>
  );
  return (
    <WithContextMenu groups={menu}>
      <div {...kept} className={cn(chatRow, "gap-1")}>
        {choosing ? (
          <ChoiceRow where="page" choosing={choosing} chatId={chat.id} className="flex min-w-0 flex-1 gap-2.5 rounded-lg px-2 py-2">
            {words}
          </ChoiceRow>
        ) : (
          <>
            <ChatLink chatId={chat.id} onClick={withShift("page", chat.id)} className="flex min-w-0 flex-1 rounded-lg py-2 ps-2.5">
              {words}
            </ChatLink>
            {children}
          </>
        )}
      </div>
    </WithContextMenu>
  );
}

export function erasedWhen({ deletedAt }: Chat, now: number): string {
  const days = deletedAt ? daysLeft(deletedAt, now) : 0;
  return days > 0 ? text.chats.erasedInDays(days) : text.chats.erasedSoon;
}
