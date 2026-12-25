import { Gauge, type LucideIcon, MessagesSquare, Plus, Settings, SquareKanban } from "lucide-react";
import { Link, useLocation } from "wouter";
import { BegunDot, useNameWithBegun } from "@/begun/begun-mark";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { Count } from "@/shell/sidebar";
import { useWaitingCount } from "@/state/data";
import { NEW } from "@/state/drafts";
import { text } from "@/text";

const tabs: { href: string; label: string; icon: LucideIcon; paths: string[] }[] = [
  { href: "/chats", label: text.nav.chats, icon: MessagesSquare, paths: ["/", "/chats", "/files", "/sessions"] },
  { href: "/board", label: text.nav.board, icon: SquareKanban, paths: ["/board"] },
  { href: "/accounts", label: text.nav.accounts, icon: Gauge, paths: ["/accounts"] },
  { href: "/settings", label: text.nav.settings, icon: Settings, paths: ["/settings", "/projects", "/skills", "/devices"] },
];

/** The bottom of the phone, under the thumb: four places to go and, apart from them, the main thing to do. */
export function TabBar() {
  const [path] = useLocation();
  const waiting = useWaitingCount();
  const newChat = useNameWithBegun(text.nav.newChat, NEW);
  return (
    <nav aria-label={text.nav.label} className="shrink-0 border-t bg-sidebar pb-safe-bottom">
      <div className="flex h-16 items-center gap-2 pe-3 ps-1">
        <ul className="flex h-full flex-1">
          {tabs.map(({ href, label, icon: Icon, paths }) => {
            const active = paths.includes(path) || (href === "/settings" && path.startsWith("/project/"));
            const count = href === "/chats" ? waiting : 0;
            return (
              <li key={href} className="h-full flex-1">
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-full flex-col items-center justify-center gap-1 rounded-lg text-label font-medium",
                    active ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  <span className="relative px-3">
                    <Icon className={cn("size-6", active && "text-foreground")} strokeWidth={1.75} />
                    {count > 0 ? <Count value={count} /> : null}
                  </span>
                  {label}
                  {count > 0 ? <span className="sr-only">{text.nav.needsMeCount(count)}</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
        <Button asChild variant="primary" className="relative size-12 rounded-full p-0 [&_svg]:size-6">
          <Link href="/new" aria-label={newChat}>
            <Plus />
            <BegunDot place={NEW} />
          </Link>
        </Button>
      </div>
    </nav>
  );
}
