import type { LucideIcon } from "lucide-react";
import { Link } from "wouter";

interface DoorProps {
  href: string;
  icon: LucideIcon;
  count: number;
  children: string;
}

/** Below the chats, to where the rest of them is. */
export function Door({ href, icon: Icon, count, children }: DoorProps) {
  return (
    <Link
      href={href}
      className="flex h-row items-center gap-2 rounded-lg px-2 text-small text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground"
    >
      <Icon className="size-3.5" />
      {children}
      <span className="ms-auto text-label tabular-nums">{count}</span>
    </Link>
  );
}
