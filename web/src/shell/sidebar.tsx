import {
  Folder,
  Gauge,
  Inbox,
  type LucideIcon,
  MonitorSmartphone,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
} from "lucide-react";
import { Link, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { SkeletonRows } from "@/components/states";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { ChatList, SectionLabel } from "@/shell/chat-list";
import { LimitsPanel } from "@/shell/limits-panel";
import { useData, useWaitingCount } from "@/state/data";
import { text } from "@/text";

const system: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/accounts", label: text.nav.accounts, icon: Gauge },
  { href: "/projects", label: text.nav.projects, icon: Folder },
  { href: "/devices", label: text.nav.devices, icon: MonitorSmartphone },
];

export function Logo({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground",
        className,
      )}
    >
      {text.app.letter}
    </span>
  );
}

export function Sidebar({ onCollapse }: { onCollapse(): void }) {
  const ready = useData((data) => data.ready);
  const now = useNow();
  return (
    <aside
      aria-label={text.nav.sidebar}
      className="flex h-full w-sidebar flex-col bg-sidebar pt-safe-top pb-safe-bottom"
    >
      <div className="flex h-16 shrink-0 items-center gap-1 ps-5 pe-2.5">
        <Link href="/" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-title font-semibold">
          <Logo />
          {text.app.name}
        </Link>
        <Button variant="ghost" size="icon" onClick={onCollapse} aria-label={text.nav.collapse} title={text.nav.collapse}>
          <PanelLeftClose />
        </Button>
      </div>
      <div className="shrink-0 px-2.5 pb-2">
        <Button asChild className="w-full justify-start bg-selected px-2.5">
          <Link href="/new">
            <Plus />
            {text.nav.newChat}
          </Link>
        </Button>
      </div>
      <nav
        aria-label={text.nav.chats}
        className="scroller quiet-scrollbar fade-below min-h-24 flex-1 px-2.5 pb-8"
      >
        {ready ? <ChatList now={now} dense /> : <SkeletonRows count={5} className="h-control" />}
      </nav>
      <nav aria-label={text.nav.system} className="shrink-0 border-t px-2.5 py-1.5">
        <SectionLabel>{text.nav.system}</SectionLabel>
        <ul>
          {system.map((item) => (
            <li key={item.href}>
              <SystemLink {...item} />
            </li>
          ))}
        </ul>
      </nav>
      <LimitsPanel now={now} />
    </aside>
  );
}

function SystemLink({ href, label, icon: Icon }: (typeof system)[number]) {
  const [active] = useRoute(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-control items-center gap-2.5 rounded-lg px-2.5 text-small text-soft-foreground",
        "transition-colors duration-150 hover:bg-hover aria-[current=page]:bg-selected aria-[current=page]:text-foreground",
      )}
    >
      <Icon className="size-4 text-muted-foreground" />
      {label}
    </Link>
  );
}

/** The sidebar folded into a strip: the way back to it, a new chat, who waits, and the system pages. */
export function Rail({ onExpand }: { onExpand(): void }) {
  const waiting = useWaitingCount();
  return (
    <aside
      aria-label={text.nav.sidebar}
      className="flex h-full w-rail flex-col items-center bg-sidebar pt-safe-top pb-safe-bottom"
    >
      <nav aria-label={text.nav.label} className="flex flex-1 flex-col items-center gap-1 py-3">
        <Link href="/" aria-label={text.nav.home} className="mb-1 rounded-full">
          <Logo />
        </Link>
        <RailButton label={text.nav.expand} onClick={onExpand}>
          <PanelLeftOpen />
        </RailButton>
        <RailLink href="/new" label={text.nav.newChat} icon={Plus} />
        {waiting > 0 ? (
          <RailButton label={`${text.nav.needsMe}: ${text.nav.needsMeCount(waiting)}`} onClick={onExpand}>
            <Inbox />
            <Count value={waiting} />
          </RailButton>
        ) : null}
        <div className="mt-auto flex flex-col gap-1">
          {system.map((item) => (
            <RailLink key={item.href} {...item} />
          ))}
        </div>
      </nav>
    </aside>
  );
}

function RailButton({ label, onClick, children }: { label: string; onClick(): void; children: React.ReactNode }) {
  return (
    <Button variant="ghost" size="icon" className="relative" onClick={onClick} aria-label={label} title={label}>
      {children}
    </Button>
  );
}

function RailLink({ href, label, icon: Icon }: (typeof system)[number]) {
  const [active] = useRoute(href);
  return (
    <Button asChild variant="ghost" size="icon" className={cn(active && "bg-selected text-foreground")}>
      <Link href={href} aria-label={label} title={label} aria-current={active ? "page" : undefined}>
        <Icon />
      </Link>
    </Button>
  );
}

/** On the corner of an icon. */
export function Count({ value }: { value: number }) {
  return (
    <span
      aria-hidden="true"
      className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-label font-semibold text-primary-foreground tabular-nums"
    >
      {value}
    </span>
  );
}
