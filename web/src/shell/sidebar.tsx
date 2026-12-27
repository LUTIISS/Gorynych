import {
  Archive,
  BookOpen,
  Folder,
  FolderTree,
  Gauge,
  Inbox,
  List,
  ListFilter,
  type LucideIcon,
  MonitorSmartphone,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  SquareKanban,
  SquareTerminal,
  Trash2,
} from "lucide-react";
import { type ReactNode, type Ref, useMemo, useRef, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import type { Chat } from "@/api/types";
import { BegunDot, BegunMark, useNameWithBegun } from "@/begun/begun-mark";
import { ChoosingBar } from "@/choosing/choosing-bar";
import { Broken } from "@/components/broken";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Tip } from "@/components/ui/tooltip";
import { ReturningRow } from "@/copies/returning-row";
import { placeOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { CALM, useInSight, useNow } from "@/lib/hooks";
import { ariaCombo, type Combo, type ShortcutId, showCombo } from "@/lib/keys";
import { later } from "@/lib/later";
import { useOverlay } from "@/lib/overlay";
import { useStill } from "@/lib/use-still";
import { inApp, TRASH } from "@/lib/windows";
import { matches } from "@/lib/words";
import { BringRow } from "@/sessions/bring/bring-row";
import { useInTerminal } from "@/sessions/shelf";
import { ChatList } from "@/shell/chat-list";
import { Door } from "@/shell/door";
import { LimitsPanel } from "@/shell/limits-panel";
import { UpdateButton, UpdateRow } from "@/shell/update-row";
import { useData, useWaitingCount } from "@/state/data";
import { NEW } from "@/state/drafts";
import { useWayTo } from "@/state/lists";
import { doIt, useKeysOf } from "@/state/shortcuts";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { Faces } from "@/tree/faces";
import { face } from "@/tree/state";

const system: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/board", label: text.nav.board, icon: SquareKanban },
  { href: "/accounts", label: text.nav.accounts, icon: Gauge },
  { href: "/projects", label: text.nav.projects, icon: Folder },
  { href: "/skills", label: text.library.title, icon: BookOpen },
  { href: "/settings/devices", label: text.setup.names.devices, icon: MonitorSmartphone },
  { href: "/settings", label: text.nav.settings, icon: Settings },
];

/**
 * The mark of the app, the three paths of packaging/icons/mark-bare.svg: one body, three heads. The body stands clear of the
 * round corners, so no clip is needed: a clip needs an id, and there may be two marks on a page.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fillRule="evenodd" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <rect width="64" height="64" rx="14" className="fill-mark-sheet" />
      <path d="M28.1 80V27.5H27.5A8.5 8.5 0 0 0 20.4 19.12L25.56 16.56Q25.7 16.5 25.55 16.5L17.25 16.5Q16.7 16.5 16.34 16.92L13.86 19.78Q13.5 20.2 12.95 20.2L6.95 20.2Q6.5 20.2 6.61 20.64L7.47 24.11Q7.55 24.45 7.9 24.45L15 24.45L15 25.4L9.05 25.4Q8.7 25.4 8.81 25.73L9.35 27.38Q9.55 28 10.2 28H15.5A3 3 0 0 1 18.5 31V80ZM19.42 20.69A1.7 1.7 0 1 1 16.18 20.69Z" className="fill-mark-clay" />
      <path d="M27.5 80V17.5A8.5 8.5 0 0 1 36 9H43.6L38.44 6.56Q38.3 6.5 38.45 6.5L46.75 6.5Q47.3 6.5 47.66 6.92L50.14 9.78Q50.5 10.2 51.05 10.2L57.05 10.2Q57.5 10.2 57.39 10.64L56.53 14.11Q56.45 14.45 56.1 14.45L49 14.45L49 15.4L54.95 15.4Q55.3 15.4 55.19 15.73L54.65 17.38Q54.45 18 53.8 18H39.5A3 3 0 0 0 36.5 21V38H37.1V80ZM44.58 10.69A1.7 1.7 0 1 0 47.82 10.69Z" className="fill-mark-green" />
      <path d="M36.5 80V37.5A8.5 8.5 0 0 1 43.6 29.12L38.44 26.56Q38.3 26.5 38.45 26.5L46.75 26.5Q47.3 26.5 47.66 26.92L50.14 29.78Q50.5 30.2 51.05 30.2L57.05 30.2Q57.5 30.2 57.39 30.64L56.53 34.11Q56.45 34.45 56.1 34.45L49 34.45L49 35.4L54.95 35.4Q55.3 35.4 55.19 35.73L54.65 37.38Q54.45 38 53.8 38H48.5A3 3 0 0 0 45.5 41V80ZM44.58 30.69A1.7 1.7 0 1 0 47.82 30.69Z" className="fill-mark-blue" />
    </svg>
  );
}

/** The room for it is there at once, so nothing below moves. */
const TreeFace = later(() => import("@/later/places").then((file) => file.TreeFace), () => <div className="flex-1" />);

/** `children` lies over it, and belongs to it for those who listen: the edge that can be pulled. */
export function Sidebar({ onCollapse, children }: { onCollapse(): void; children?: ReactNode }) {
  const ready = useData((data) => data.ready);
  const chats = useData((data) => data.chats);
  const keysOf = useKeysOf();
  const now = useNow();
  const seen = useStore(face, (value) => value);
  const list = useRef<HTMLElement>(null);
  const [waitingHead, setWaitingHead] = useState<HTMLElement | null>(null);
  const isInSight = useInSight(waitingHead, true);
  return (
    <aside
      aria-label={text.nav.sidebar}
      className="theme-trunk flex h-full w-full flex-col bg-sidebar select-none pt-safe-top pb-safe-bottom"
    >
      <div data-head className="flex h-header shrink-0 items-center gap-1 ps-4 pe-2.5">
        <Link
          href="/"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-title font-semibold pointer-coarse:min-h-control"
        >
          <Logo className="size-7" />
          {text.app.name}
        </Link>
        <Tip label={text.nav.collapse} keys={showCombo(keysOf("sidebar"))}>
          <Button variant="ghost" size="icon" className="[&_svg]:size-4.5" onClick={onCollapse} aria-label={text.nav.collapse}>
            <PanelLeftClose />
          </Button>
        </Tip>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 px-2.5 pb-1.5">
        <Button asChild className="w-full justify-start gap-2 bg-selected px-2">
          <Link href="/new">
            <Plus />
            <span className="flex-1">{text.nav.newChat}</span>
            <BegunMark place={NEW} />
            {inApp() ? <Hint combo={keysOf("new-chat")} /> : null}
          </Link>
        </Button>
        <Faces
          value={seen}
          onChange={(next) => face.set(next)}
          onAgain={() => list.current?.scrollTo({ top: 0, behavior: matchMedia(CALM).matches ? "auto" : "smooth" })}
          seesWaiting={waitingHead !== null && isInSight}
        />
      </div>
      {seen === "files" && ready ? (
        <TreeFace />
      ) : (
        <>
          {ready ? (
            <Chats chats={chats} now={now} view={list} waitingHead={setWaitingHead} />
          ) : (
            <>
              <Finding />
              <div className="min-h-24 flex-1 px-2.5">
                <SkeletonRows count={6} className="h-row" />
              </div>
            </>
          )}
        </>
      )}
      {seen === "chats" ? <ChoosingBar where="sidebar" className="mx-2.5 mb-2" /> : null}
      <BringRow className="mx-2.5 mb-2" />
      <ReturningRow className="mx-2.5 mb-2" />
      <UpdateRow />
      <Broken where="limits" instead={() => null}>
        <LimitsPanel now={now} />
      </Broken>
      <nav aria-label={text.nav.system} className="shrink-0 border-t p-1.5">
        <ul className="flex">
          {system.map((item) => (
            <li key={item.href} className="flex flex-1 justify-center">
              <SystemLink {...item} side="top" />
            </li>
          ))}
        </ul>
      </nav>
      {children}
    </aside>
  );
}

/**
 * The ways to a chat that is not in sight. There is one field here and never two: with many projects it narrows this list, and the search
 * through everything stands beside it as a sign. Its keys are the same.
 */
function Finding({ field }: { field?: ReactNode }) {
  const overlay = useOverlay();
  const keys = useKeysOf()("search");
  const toChats = useWayTo("/chats");
  const door = { type: "button", "aria-haspopup": "dialog", "aria-keyshortcuts": ariaCombo(keys), onClick: () => overlay.open("search") } as const;
  return (
    <div className="flex shrink-0 gap-1 px-2.5 pb-2">
      {field ?? (
        // Looks like a field and is a door: the search needs more room than there is here
        <button
          {...door}
          className="flex h-control min-w-0 flex-1 items-center gap-2 rounded-lg border px-2 text-start text-small text-muted-foreground transition-colors duration-150 hover:border-input hover:text-foreground"
        >
          <Search className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{text.search.open}</span>
          <Hint combo={keys} />
        </button>
      )}
      {field ? (
        <Tip label={text.search.open} keys={showCombo(keys)}>
          <Button {...door} variant="ghost" size="icon" className="[&_svg]:size-4" aria-label={text.search.open}>
            <Search />
          </Button>
        </Tip>
      ) : null}
      <Tip label={text.nav.allChats}>
        <Button asChild variant="ghost" size="icon" className="[&_svg]:size-4">
          <Link href={toChats} aria-label={text.nav.allChats}>
            <List />
          </Link>
        </Button>
      </Tip>
    </div>
  );
}

/** The keys for it, where there is a keyboard. For those who listen they are told by the button. */
function Hint({ combo }: { combo: Combo }) {
  return (
    <kbd aria-hidden="true" className="font-sans text-label font-normal text-muted-foreground pointer-coarse:hidden">
      {showCombo(combo)}
    </kbd>
  );
}

/** From here on it is quicker to type a name than to look for it. */
const MANY = 8;

const asBefore = (before: boolean) => before;

interface ChatsProps {
  chats: Chat[];
  now: number;
  /** What scrolls. */
  view: Ref<HTMLElement>;
  waitingHead: Ref<HTMLDivElement>;
}

function Chats({ chats, now, view, waitingHead }: ChatsProps) {
  const projects = useData((data) => data.projects);
  const terminal = useInTerminal();
  const [archived, thrown] = (["archive", "trash"] as const).map((place) => chats.filter((chat) => placeOf(chat) === place).length) as [number, number];
  const [typed, setTyped] = useState("");
  // The page of all chats has a field of its own for the same list. While a hand is at the rows none comes and none goes.
  const [isOnPage] = useRoute("/chats");
  const { still: hasField, hands } = useStill(projects.length > MANY && !isOnPage, asBefore);
  const words = hasField ? typed.trim() : "";
  const [found, foundOpen] = useMemo(() => {
    if (!words) return [chats, terminal];
    const names = new Set(projects.filter(({ name }) => matches(name, words)).map(({ id }) => id));
    const isWanted = (projectId: string | undefined, title: string) =>
      (projectId !== undefined && names.has(projectId)) || matches(title, words);
    return [
      chats.filter(({ projectId, title }) => isWanted(projectId, title)),
      terminal.filter(({ projectId, title }) => isWanted(projectId, title)),
    ];
  }, [chats, terminal, projects, words]);
  const nothing = words !== "" && foundOpen.length === 0 && !found.some((chat) => placeOf(chat) === "chats");
  const empty = projects.length + terminal.length === 0 && !chats.some((chat) => placeOf(chat) === "chats");
  return (
    <div {...hands} className="contents">
      <Finding
        field={
          hasField ? (
            <SearchField
              label={text.chats.filter}
              value={typed}
              onChange={setTyped}
              icon={ListFilter}
              tight
              onKeyDown={(event) => event.key === "Escape" && setTyped("")}
              className="flex-1"
            />
          ) : undefined
        }
      />
      <nav ref={view} data-chats aria-label={text.nav.chats} className="scroller quiet-scrollbar fade-below min-h-24 flex-1 px-2.5 pb-8">
        {nothing || empty ? (
          <p role="status" className="px-2 py-1.5 text-small text-muted-foreground">
            {empty ? text.chats.sidebarEmpty : text.chats.filterNothing}
          </p>
        ) : (
          <ChatList chats={found} terminal={foundOpen} now={now} dense found={words !== ""} waitingHead={waitingHead} />
        )}
        {words ? null : (
          <div className="mt-1.5">
            {terminal.length > 0 ? (
              <Door href="/sessions" icon={SquareTerminal} count={terminal.length}>
                {text.sessions.title}
              </Door>
            ) : null}
            {archived > 0 ? (
              <Door href="/chats?tab=archive" icon={Archive} count={archived}>
                {text.nav.archive}
              </Door>
            ) : null}
            {thrown > 0 ? (
              <Door href={TRASH} icon={Trash2} count={thrown}>
                {text.chats.trash}
              </Door>
            ) : null}
          </div>
        )}
      </nav>
    </div>
  );
}

/** The menu of the app has keys for these. */
const shortcutTo: Record<string, ShortcutId> = { "/new": "new-chat", "/settings": "settings" };

const isIn = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** Where one goes once a day, so an icon is enough. */
function SystemLink({ href, label, icon: Icon, side }: (typeof system)[number] & { side: "top" | "right" }) {
  const way = useWayTo(href);
  const [path] = useLocation();
  // The way to a phone is one of the settings, and has a door of its own here. Only one of the two is where one is.
  const active = isIn(path, href) && !system.some((other) => other.href.startsWith(`${href}/`) && isIn(path, other.href));
  const keysOf = useKeysOf();
  const own = shortcutTo[href];
  const isNew = href === "/new";
  const withDraft = useNameWithBegun(label, NEW);
  return (
    <Tip label={label} side={side} keys={own && inApp() ? showCombo(keysOf(own)) : undefined}>
      <Button asChild variant="ghost" size="icon" className={cn("relative [&_svg]:size-4.5", active && "bg-selected text-foreground")}>
        <Link href={way} aria-label={isNew ? withDraft : label} aria-current={active ? "page" : undefined}>
          <Icon />
          {isNew ? <BegunDot place={NEW} /> : null}
        </Link>
      </Button>
    </Tip>
  );
}

/** The sidebar folded into a strip: the way back to it, a new chat, who waits, and the system pages. */
export function Rail({ onExpand }: { onExpand(): void }) {
  const waiting = useWaitingCount();
  const overlay = useOverlay();
  const keysOf = useKeysOf();
  return (
    <aside
      aria-label={text.nav.sidebar}
      className="theme-trunk flex h-full w-rail flex-col items-center bg-sidebar select-none pt-safe-top pb-safe-bottom"
    >
      {/* A phone on its side is lower than the strip is long */}
      <nav aria-label={text.nav.label} className="scroller no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 py-3 *:shrink-0">
        <Link
          href="/"
          aria-label={text.nav.home}
          className="mb-1 flex items-center justify-center rounded-full pointer-coarse:size-control"
        >
          <Logo />
        </Link>
        <RailButton label={text.nav.expand} keys={showCombo(keysOf("sidebar"))} onClick={onExpand}>
          <PanelLeftOpen />
        </RailButton>
        <SystemLink href="/new" label={text.nav.newChat} icon={Plus} side="right" />
        <RailButton label={text.search.open} keys={showCombo(keysOf("search"))} onClick={() => overlay.open("search")}>
          <Search />
        </RailButton>
        <SystemLink href="/chats" label={text.nav.allChats} icon={List} side="right" />
        <SystemLink href="/files" label={text.tree.files} icon={FolderTree} side="right" />
        {waiting > 0 ? (
          <RailButton
            label={`${text.nav.needsMe}: ${text.nav.needsMeCount(waiting)}`}
            keys={showCombo(keysOf("needs-me"))}
            onClick={() => doIt("needs-me")}
          >
            <Inbox />
            <Count value={waiting} />
          </RailButton>
        ) : null}
        <div className="mt-auto flex flex-col gap-1">
          <UpdateButton />
          {system.map((item) => (
            <SystemLink key={item.href} {...item} side="right" />
          ))}
        </div>
      </nav>
    </aside>
  );
}

interface RailButtonProps {
  label: string;
  keys: string;
  onClick(): void;
  children: React.ReactNode;
}

function RailButton({ label, keys, onClick, children }: RailButtonProps) {
  return (
    <Tip label={label} keys={keys} side="right">
      <Button variant="ghost" size="icon" className="relative" onClick={onClick} aria-label={label}>
        {children}
      </Button>
    </Tip>
  );
}

/** On the corner of an icon. */
export function Count({ value }: { value: number }) {
  return (
    <span
      aria-hidden="true"
      className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-warning-mark px-1 text-label font-semibold text-warning-mark-foreground tabular-nums"
    >
      {value}
    </span>
  );
}
