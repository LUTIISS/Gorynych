import { Eraser, Funnel, Plus, Search, SquareTerminal, Undo2 } from "lucide-react";
import { Tabs } from "radix-ui";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { Link } from "wouter";
import type { Chat, Session } from "@/api/types";
import { Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { useAddress, useWords } from "@/lib/address";
import {
  type Activity,
  type Filters,
  filterChats,
  lately,
  newestFirst,
  type Place,
  placeOf,
  waiting,
} from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useMedia, useNow, WIDE } from "@/lib/hooks";
import { accountLabel } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { NewsOffer } from "@/news/news-offer";
import { filterOpen } from "@/sessions/sessions";
import { useInTerminal } from "@/sessions/shelf";
import { ChatList } from "@/shell/chat-list";
import { ChatRow, TrashRow } from "@/shell/chat-row";
import { Door } from "@/shell/door";
import { Screen } from "@/shell/screen";
import { ask, restore } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { providerNames, text } from "@/text";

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
  const { get, set } = useAddress();
  const place = places.find((one) => one.place === get("tab"))?.place ?? "chats";
  const keepWords = useCallback((q: string) => set({ q }), [set]);
  const [words, setWords] = useWords(get("q") ?? "", keepWords);
  const filters: Filters = {
    words,
    projectId: get("project"),
    accountId: get("account"),
    activity: get("state") as Activity | undefined,
  };
  const filtered = words.trim() !== "" || Boolean(filters.projectId || filters.accountId || filters.activity);
  const [opened, setOpened] = useState(false);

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
            <Button
              variant="ghost"
              size="icon"
              aria-label={text.chats.filters}
              aria-expanded={opened || filtered}
              onClick={() => setOpened(!opened)}
              className={cn(filtered && "bg-selected text-foreground")}
            >
              <Funnel />
            </Button>
            <Button variant="ghost" size="icon" aria-label={text.search.open} onClick={() => overlay.open("search")}>
              <Search />
            </Button>
          </div>
        )
      }
    >
      {ready ? <NewsOffer /> : null}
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
          <PlaceTabs chats={chats} />
          {wide || opened || filtered ? (
            <FilterRow filters={filters} onWords={setWords} onChange={set} onReset={filtered ? reset : undefined} />
          ) : null}
          <Tabs.Content value={place} tabIndex={-1} className="pt-3 outline-none">
            <Found
              place={place}
              chats={chats.filter((chat) => isIn(chat, place))}
              terminal={place === "chats" ? terminal : NONE}
              filters={filters}
              filtered={filtered}
              onReset={reset}
            />
          </Tabs.Content>
        </Tabs.Root>
      )}
    </Screen>
  );
}

const NONE: Session[] = [];

/** A chat that waits for the person comes up among the chats even when it lies in the archive. */
const isIn = (chat: Chat, place: Place) =>
  placeOf(chat) === place || (place === "chats" && placeOf(chat) === "archive" && waiting(chat).length > 0);

function PlaceTabs({ chats }: { chats: Chat[] }) {
  const count = (place: Place) => chats.filter((chat) => placeOf(chat) === place).length;
  return (
    <Tabs.List aria-label={text.chats.where} className="flex rounded-xl border bg-sunken p-0.5 sm:w-fit">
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

/** Radix wants a value for every option, and "no matter which" is one of them. */
const ANY = "any";

interface FilterRowProps {
  filters: Filters;
  onWords(words: string): void;
  onChange(changes: Record<string, string | undefined>): void;
  onReset?: () => void;
}

function FilterRow({ filters, onWords, onChange, onReset }: FilterRowProps) {
  const projects = useData((data) => data.projects);
  const accounts = useData((data) => data.accounts);
  const chats = useData((data) => data.chats);
  const choose = (name: string) => (value: string) => onChange({ [name]: value === ANY ? undefined : value });
  const accountName = ({ provider, name }: (typeof accounts)[number]) =>
    [providerNames[provider], accountLabel({ provider, accountName: name })].filter(Boolean).join(" ");

  return (
    <div role="search" aria-label={text.chats.filters} className="flex flex-wrap items-center gap-2 pt-3">
      <SearchField
        label={text.chats.words}
        value={filters.words ?? ""}
        onChange={onWords}
        // Next to the choices only where they are not cut: up to there the sidebar takes its part of the width.
        className="basis-full xl:basis-popup xl:grow"
      />
      <Select
        label={text.chats.project}
        value={filters.projectId ?? ANY}
        options={[
          { value: ANY, label: text.chats.allProjects },
          ...lately(projects, chats).map(({ id, name }) => ({ value: id, label: name })),
        ]}
        onChange={choose("project")}
        className="w-auto min-w-0 flex-1 basis-32"
      />
      <Select
        label={text.chats.account}
        value={filters.accountId ?? ANY}
        options={[
          { value: ANY, label: text.chats.allAccounts },
          ...accounts.map((account) => ({ value: account.id, label: accountName(account) })),
        ]}
        onChange={choose("account")}
        className="w-auto min-w-0 flex-1 basis-32"
      />
      <Select
        label={text.chats.activity}
        value={filters.activity ?? ANY}
        options={[
          { value: ANY, label: text.chats.anyActivity },
          { value: "needs", label: text.chats.needs },
          { value: "working", label: text.chats.inWork },
          { value: "free", label: text.chats.free },
        ]}
        onChange={choose("state")}
        className="w-auto min-w-0 flex-1 basis-32"
      />
      {onReset ? (
        <Button variant="ghost" size="compact" onClick={onReset}>
          {text.chats.reset}
        </Button>
      ) : null}
    </div>
  );
}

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
  const projects = useData((data) => data.projects);
  const overlay = useOverlay();
  const now = useNow();
  const found = useMemo(() => filterChats(chats, filters).toSorted(newestFirst), [chats, filters]);
  const open = useMemo(() => filterOpen(terminal, filters), [terminal, filters]);
  const words = filters.words?.trim();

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
      </nav>
    );
  }
  if (place === "archive") {
    if (chats.length === 0) return <Empty title={text.chats.archiveEmpty}>{text.chats.archiveEmptyText}</Empty>;
    return (
      <ul data-chats aria-label={text.nav.archive} className="-mx-2.5">
        {found.map((chat) => (
          <li key={chat.id}>
            <ChatRow chat={chat} now={now} project={projects.find(({ id }) => id === chat.projectId)?.name} />
          </li>
        ))}
      </ul>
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
