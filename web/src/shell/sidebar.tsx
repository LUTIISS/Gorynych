import {
  Archive,
  BookOpen,
  Folder,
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
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useRoute } from "wouter";
import type { Chat } from "@/api/types";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Tip } from "@/components/ui/tooltip";
import { placeOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { ariaCombo, type Combo, type ShortcutId, showCombo } from "@/lib/keys";
import { useOverlay } from "@/lib/overlay";
import { inApp } from "@/lib/windows";
import { matches } from "@/lib/words";
import { useInTerminal } from "@/sessions/shelf";
import { ChatList } from "@/shell/chat-list";
import { Door } from "@/shell/door";
import { LimitsPanel } from "@/shell/limits-panel";
import { UpdateButton, UpdateRow } from "@/shell/update-row";
import { useData, useWaitingCount } from "@/state/data";
import { doIt, useKeysOf } from "@/state/shortcuts";
import { text } from "@/text";

const system: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/board", label: text.nav.board, icon: SquareKanban },
  { href: "/accounts", label: text.nav.accounts, icon: Gauge },
  { href: "/projects", label: text.nav.projects, icon: Folder },
  { href: "/skills", label: text.library.title, icon: BookOpen },
  { href: "/devices", label: text.nav.devices, icon: MonitorSmartphone },
  { href: "/settings", label: text.nav.settings, icon: Settings },
];

/**
 * The mark of the app, as in public/icons/icon.svg: three voices come in one after another and go on together. The bars
 * end at the edge by themselves, without a clip, because a clip needs an id and there may be two marks on a page.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <rect width="32" height="32" rx="7" className="fill-mark-sheet" />
      <path d="M8 6h24v4H8a2 2 0 0 1 0-4z" className="fill-mark-clay" />
      <path d="M14 14h18v4H14a2 2 0 0 1 0-4z" className="fill-mark-green" />
      <path d="M20 22h12v4H20a2 2 0 0 1 0-4z" className="fill-mark-blue" />
    </svg>
  );
}

export function Sidebar({ onCollapse }: { onCollapse(): void }) {
  const ready = useData((data) => data.ready);
  const chats = useData((data) => data.chats);
  const overlay = useOverlay();
  const keysOf = useKeysOf();
  const now = useNow();
  const archived = chats.filter((chat) => placeOf(chat) === "archive").length;
  return (
    <aside
      aria-label={text.nav.sidebar}
      className="flex h-full w-sidebar flex-col bg-sidebar pt-safe-top pb-safe-bottom"
    >
      <div className="flex h-header shrink-0 items-center gap-1 ps-4 pe-2.5">
        <Link href="/" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-title font-semibold">
          <Logo className="size-7" />
          {text.app.name}
        </Link>
        <Tip label={text.nav.collapse} keys={showCombo(keysOf("sidebar"))}>
          <Button variant="ghost" size="icon" className="[&_svg]:size-4.5" onClick={onCollapse} aria-label={text.nav.collapse}>
            <PanelLeftClose />
          </Button>
        </Tip>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 px-2.5 pb-2">
        <Button asChild className="w-full justify-start gap-2 bg-selected px-2">
          <Link href="/new">
            <Plus />
            <span className="flex-1">{text.nav.newChat}</span>
            {inApp() ? <Hint combo={keysOf("new-chat")} /> : null}
          </Link>
        </Button>
        <div className="flex gap-1">
          {/* Looks like a field and is a door: the search needs more room than there is here */}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-keyshortcuts={ariaCombo(keysOf("search"))}
            onClick={() => overlay.open("search")}
            className="flex h-control min-w-0 flex-1 items-center gap-2 rounded-lg border px-2 text-start text-small text-muted-foreground transition-colors duration-150 hover:border-input hover:text-foreground"
          >
            <Search className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{text.search.open}</span>
            <Hint combo={keysOf("search")} />
          </button>
          <Tip label={text.nav.allChats}>
            <Button asChild variant="ghost" size="icon" className="[&_svg]:size-4">
              <Link href="/chats" aria-label={text.nav.allChats}>
                <List />
              </Link>
            </Button>
          </Tip>
        </div>
      </div>
      {ready ? (
        <Chats chats={chats} now={now} archived={archived} />
      ) : (
        <div className="min-h-24 flex-1 px-2.5">
          <SkeletonRows count={6} className="h-row" />
        </div>
      )}
      <UpdateRow />
      <LimitsPanel now={now} />
      <nav aria-label={text.nav.system} className="shrink-0 border-t p-1.5">
        <ul className="flex">
          {system.map((item) => (
            <li key={item.href} className="flex flex-1 justify-center">
              <SystemLink {...item} side="top" />
            </li>
          ))}
        </ul>
      </nav>
    </aside>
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

function Chats({ chats, now, archived }: { chats: Chat[]; now: number; archived: number }) {
  const projects = useData((data) => data.projects);
  const terminal = useInTerminal();
  const [typed, setTyped] = useState("");
  const words = projects.length > MANY ? typed.trim() : "";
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
    <>
      {projects.length > MANY ? (
        <SearchField
          label={text.chats.filter}
          value={typed}
          onChange={setTyped}
          icon={ListFilter}
          tight
          onKeyDown={(event) => event.key === "Escape" && setTyped("")}
          className="mx-2.5 mb-1.5 shrink-0"
        />
      ) : null}
      <nav aria-label={text.nav.chats} className="scroller quiet-scrollbar fade-below min-h-24 flex-1 px-2.5 pb-8">
        {nothing || empty ? (
          <p role="status" className="px-2 py-1.5 text-small text-muted-foreground">
            {empty ? text.chats.sidebarEmpty : text.chats.filterNothing}
          </p>
        ) : (
          <ChatList chats={found} terminal={foundOpen} now={now} dense found={words !== ""} />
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
          </div>
        )}
      </nav>
    </>
  );
}

/** The menu of the app has keys for these. */
const shortcutTo: Record<string, ShortcutId> = { "/new": "new-chat", "/settings": "settings" };

/** Where one goes once a day, so an icon is enough. */
function SystemLink({ href, label, icon: Icon, side }: (typeof system)[number] & { side: "top" | "right" }) {
  const [active] = useRoute(`${href}/*?`);
  const keysOf = useKeysOf();
  const own = shortcutTo[href];
  return (
    <Tip label={label} side={side} keys={own && inApp() ? showCombo(keysOf(own)) : undefined}>
      <Button asChild variant="ghost" size="icon" className={cn("[&_svg]:size-4.5", active && "bg-selected text-foreground")}>
        <Link href={href} aria-label={label} aria-current={active ? "page" : undefined}>
          <Icon />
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
      className="flex h-full w-rail flex-col items-center bg-sidebar pt-safe-top pb-safe-bottom"
    >
      {/* A phone on its side is lower than the strip is long */}
      <nav aria-label={text.nav.label} className="scroller no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 py-3 *:shrink-0">
        <Link href="/" aria-label={text.nav.home} className="mb-1 rounded-full">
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
