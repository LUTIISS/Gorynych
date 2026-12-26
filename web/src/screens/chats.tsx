import { Eraser, FolderTree, Plus, Search, SquareTerminal, Undo2 } from "lucide-react";
import { Tabs } from "radix-ui";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import type { Chat, Session } from "@/api/types";
import { ChoosingBar } from "@/choosing/choosing-bar";
import { end } from "@/choosing/state";
import { timesOf } from "@/clock/times";
import { FilterBar, FilterButton, FilterChips, type FilterGroup, pick, pickAccount, pickProject } from "@/components/filters";
import { ListHead } from "@/components/list-head";
import { Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { ReturningRow } from "@/copies/returning-row";
import { useAddress, useWords } from "@/lib/address";
import {
  type Activity,
  type Filters,
  filterChats,
  lately,
  newestFirst,
  type Place,
  placeName,
  placeOf,
  waiting,
} from "@/lib/chats";
import { cn } from "@/lib/cn";
import { ROOMY, useMedia, useNow, WIDE } from "@/lib/hooks";
import { later } from "@/lib/later";
import { useOverlay } from "@/lib/overlay";
import { useEveryProject } from "@/macs/everywhere";
import { isSecret, readPasted } from "@/pasted/read";
import { NewsOffer } from "@/news/news-offer";
import { useLinesOf } from "@/overview/brief";
import { BringRow } from "@/sessions/bring/bring-row";
import { filterOpen } from "@/sessions/sessions";
import { useInTerminal } from "@/sessions/shelf";
import { ChatList } from "@/shell/chat-list";
import { ChatRow, TrashRow } from "@/shell/chat-row";
import { Door } from "@/shell/door";
import { Screen } from "@/shell/screen";
import { Welcome } from "@/shell/welcome";
import { ask, restore } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { text } from "@/text";

const PastedWords = later(() => import("@/later/places").then((file) => file.PastedWords));

const places: { place: Place; label: string }[] = [
  { place: "chats", label: text.chats.title },
  { place: "archive", label: text.nav.archive },
  { place: "trash", label: text.chats.trash },
];

/** All chats there are. The home of the phone, and on a wide screen the place to find, put away and throw out. */
export function ChatsScreen() {
  const ready = useData((data) => data.ready);
  const chats = useData((data) => data.chats);
  const terminal = useInTerminal();
  const overlay = useOverlay();
  const wide = useMedia(WIDE);
  const roomy = useMedia(ROOMY);
  const { get, set } = useAddress();
  const place = places.find((one) => one.place === get("tab"))?.place ?? "chats";
  const keepWords = useCallback((q: string) => set({ q: isSecret(q) ? undefined : q }), [set]);
  const [words, setWords] = useWords(get("q") ?? "", keepWords);
  const isLink = readPasted(words) !== undefined;
  const filters: Filters = {
    words,
    projectId: get("project"),
    accountId: get("account"),
    activity: get("state") as Activity | undefined,
  };
  const filtered = words.trim() !== "" || Boolean(filters.projectId || filters.accountId || filters.activity);
  const groups = useGroups(filters, set);
  const field = { find: text.chats.words, words, onWords: setWords };

  const reset = () => {
    setWords("");
    set({ q: undefined, project: undefined, account: undefined, state: undefined });
  };

  return (
    <Screen
      title={text.chats.title}
      actions={
        wide ? null : (
          <div className="-me-2 flex">
            {/* In the sidebar they are the other face of the list */}
            <Button asChild variant="ghost" size="icon">
              <Link href="/files" aria-label={text.tree.files}>
                <FolderTree />
              </Link>
            </Button>
            <FilterButton groups={groups} field={field} />
            <Button variant="ghost" size="icon" aria-label={text.search.open} onClick={() => overlay.open("search")}>
              <Search />
            </Button>
          </div>
        )
      }
    >
      {ready ? <NewsOffer /> : null}
      {/* Where there is a sidebar it stands there */}
      {ready && !roomy ? <BringRow className="mb-3" /> : null}
      {ready && !roomy ? <ReturningRow className="mb-3" /> : null}
      {ready ? <Welcome className="mb-6" /> : null}
      {!ready ? (
        <SkeletonRows count={7} />
      ) : chats.length + terminal.length === 0 ? (
        <Message
          title={text.chats.empty}
          action={
            <Button asChild variant="primary">
              <Link href="/new">
                <Plus />
                {text.nav.newChat}
              </Link>
            </Button>
          }
        >
          {text.chats.emptyText}
        </Message>
      ) : (
        <Tabs.Root value={place} onValueChange={(tab) => set({ tab: tab === "chats" ? undefined : tab })}>
          {/* As wide as the rows, whose ground is a little wider than their words */}
          <ListHead choice={[place, ...Object.values(filters)].join()} className="-mx-2.5 -mt-3 px-2.5 pt-3 pb-2">
            {wide ? (
              <div className="flex items-start gap-4">
                <PlaceTabs chats={chats} />
                {/* The tabs have an edge around them, so what stands beside them begins a little lower */}
                <FilterBar groups={groups} field={field} className="min-w-0 flex-1 pt-0.75" />
              </div>
            ) : (
              <>
                <PlaceTabs chats={chats} />
                <FilterChips groups={groups} field={field} withWords className="pt-2" />
              </>
            )}
          </ListHead>
          <Tabs.Content value={place} tabIndex={-1} className="pt-1 outline-none">
            {isLink ? (
              <PastedWords words={words} onDone={() => setWords("")} />
            ) : (
              <Found
                place={place}
                chats={chats.filter((chat) => isIn(chat, place))}
                terminal={place === "chats" ? terminal : NONE}
                filters={filters}
                filtered={filtered}
                onReset={reset}
              />
            )}
          </Tabs.Content>
        </Tabs.Root>
      )}
    </Screen>
  );
}

const NONE: Session[] = [];
const NO_CHATS: Chat[] = [];

/** A chat that waits for the person comes up among the chats even when it lies in the archive. */
const isIn = (chat: Chat, place: Place) =>
  placeOf(chat) === place || (place === "chats" && placeOf(chat) === "archive" && waiting(chat).length > 0);

function PlaceTabs({ chats }: { chats: Chat[] }) {
  const count = (place: Place) => chats.filter((chat) => placeOf(chat) === place).length;
  return (
    <Tabs.List aria-label={text.chats.where} className="flex shrink-0 rounded-xl border bg-sunken p-0.5 sm:w-fit">
      {places.map(({ place, label }) => (
        <Tabs.Trigger
          key={place}
          value={place}
          className={cn(
            "flex h-control flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-small font-medium sm:px-4",
            "text-muted-foreground transition-colors duration-150 hover:text-foreground",
            "data-[state=active]:bg-selected data-[state=active]:text-foreground",
          )}
        >
          {label}
          {count(place) > 0 ? (
            <span className="font-normal text-muted-foreground tabular-nums">{count(place)}</span>
          ) : null}
        </Tabs.Trigger>
      ))}
    </Tabs.List>
  );
}

const activities: { id: Activity; label: string }[] = [
  { id: "needs", label: text.chats.needs },
  { id: "working", label: text.chats.inWork },
  { id: "free", label: text.chats.free },
];
const byTheClock: { id: Activity; label: string } = { id: "clock", label: text.clock.group };

function useGroups(filters: Filters, set: (changes: Record<string, string | undefined>) => void): FilterGroup[] {
  const projects = useData((data) => data.projects);
  const accounts = useData((data) => data.accounts);
  const chats = useData((data) => data.chats);
  const isRepeated = useData((data) => data.repeats.some(({ on }) => on));
  // Nobody has to choose what nobody has.
  const states = isRepeated || filters.activity === "clock" ? [...activities, byTheClock] : activities;
  return [
    pick(text.chats.activity, filters.activity, states, (state) => set({ state })),
    pickAccount(accounts, filters.accountId, (account) => set({ account })),
    pickProject(lately(projects, chats), filters.projectId, (project) => set({ project })),
  ];
}

/** An archive may have thousands, after everything was added from a terminal. */
const PART = 200;

interface FoundProps {
  place: Place;
  chats: Chat[];
  /** Only among the chats: nothing of it is in the archive or in the trash. */
  terminal: Session[];
  filters: Filters;
  filtered: boolean;
  onReset(): void;
}

function Found({ place, chats, terminal, filters, filtered, onReset }: FoundProps) {
  const projects = useEveryProject();
  const overlay = useOverlay();
  const now = useNow();
  const repeats = useData((data) => data.repeats);
  const found = useMemo(
    () => filterChats(chats, filters, timesOf(repeats)).toSorted(newestFirst),
    [chats, filters, repeats],
  );
  const open = useMemo(() => filterOpen(terminal, filters), [terminal, filters]);
  const words = filters.words?.trim();
  const [many, setMany] = useState(PART);
  useLinesOf(place === "chats" ? found : NO_CHATS);
  // Whoever goes to another list, or away from here, has nothing chosen there.
  useEffect(() => () => end("page"), [place]);
  const bar = <ChoosingBar where="page" all={found.map(({ id }) => id)} className="sticky bottom-3 z-1 mt-3" />;

  if (chats.length + terminal.length > 0 && found.length + open.length === 0 && filtered) {
    return (
      <Message
        title={text.chats.nothing}
        action={
          <div className="flex flex-wrap gap-2">
            <Button onClick={onReset}>{text.chats.reset}</Button>
            {words ? (
              <Button variant="ghost" onClick={() => overlay.open("search", words)}>
                <Search />
                {text.chats.searchInside}
              </Button>
            ) : null}
          </div>
        }
        className="pt-4"
      >
        {text.chats.nothingText}
      </Message>
    );
  }
  if (place === "chats") {
    if (chats.length + terminal.length === 0) return <Empty title={text.chats.empty}>{text.chats.emptyText}</Empty>;
    return (
      <nav aria-label={text.chats.title} className="-mx-2.5 flex flex-col gap-3">
        <ChatList chats={found} terminal={open} now={now} found={filtered} />
        {terminal.length > 0 && !filtered ? (
          <Door href="/sessions" icon={SquareTerminal} count={terminal.length}>
            {text.sessions.title}
          </Door>
        ) : null}
        {bar}
      </nav>
    );
  }
  if (place === "archive") {
    if (chats.length === 0) return <Empty title={text.chats.archiveEmpty}>{text.chats.archiveEmptyText}</Empty>;
    return (
      <>
        <ul data-chats aria-label={text.nav.archive} className="-mx-2.5">
          {found.slice(0, many).map((chat) => (
            <li key={chat.id}>
              <ChatRow chat={chat} now={now} project={placeName(chat, projects)} />
            </li>
          ))}
        </ul>
        {found.length > many ? (
          <Button variant="ghost" onClick={() => setMany(many + PART)} className="mt-2 -ms-4">
            {text.chats.showMore(Math.min(PART, found.length - many))}
          </Button>
        ) : null}
        {bar}
      </>
    );
  }
  if (chats.length === 0) return <Empty title={text.chats.trashEmpty}>{text.chats.trashText}</Empty>;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-2">
        <p className="min-w-0 flex-1 basis-popup text-small text-muted-foreground">{text.chats.trashText}</p>
        <Button variant="ghost" size="compact" className="-mx-3 text-danger" onClick={() => ask({ kind: "empty" })}>
          <Eraser />
          {text.chats.emptyTrash}
        </Button>
      </div>
      <ul data-chats aria-label={text.chats.trash} className="-mx-2.5">
        {found.map((chat) => (
          <li key={chat.id}>
            <TrashRow chat={chat} now={now}>
              <Button variant="ghost" size="compact" onClick={() => void restore(chat)}>
                <Undo2 className="max-sm:hidden" />
                {text.actions.restore}
              </Button>
              <Button variant="ghost" size="compact" className="text-danger" onClick={() => ask({ kind: "erase", chat })}>
                <Eraser className="max-sm:hidden" />
                {text.actions.erase}
              </Button>
            </TrashRow>
          </li>
        ))}
      </ul>
      {bar}
    </>
  );
}

function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Message title={title} className="pt-4">
      {children}
    </Message>
  );
}
