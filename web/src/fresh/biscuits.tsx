import {
  ArrowDownUp,
  Bell,
  BookOpen,
  Bug,
  Cookie,
  DoorOpen,
  FileText,
  Flame,
  Folder,
  Gauge,
  GitBranch,
  Globe,
  Kanban,
  ListChecks,
  Lock,
  type LucideIcon,
  MessageSquare,
  Mic,
  Monitor,
  MonitorSmartphone,
  Pause,
  Play,
  Server,
  Shield,
  Shirt,
  Sparkles,
  SquareTerminal,
  Timer,
  Undo2,
} from "lucide-react";
import { OUTLINE, PEARLS } from "@/chronicle/biscuit";
import { cn } from "@/lib/cn";
import type { Icon } from "./versions";

const icons: Record<Icon, LucideIcon> = {
  arrows: ArrowDownUp,
  bell: Bell,
  board: Kanban,
  book: BookOpen,
  branch: GitBranch,
  bug: Bug,
  clock: Timer,
  cookie: Cookie,
  devices: MonitorSmartphone,
  door: DoorOpen,
  file: FileText,
  folder: Folder,
  gauge: Gauge,
  globe: Globe,
  hero: Flame,
  lock: Lock,
  mac: Monitor,
  message: MessageSquare,
  mic: Mic,
  pause: Pause,
  play: Play,
  server: Server,
  shield: Shield,
  shirt: Shirt,
  sparkles: Sparkles,
  task: ListChecks,
  terminal: SquareTerminal,
  undo: Undo2,
};

/** What is new comes out of the oven, as everything here that one has done: a gingerbread with a sign in sugar on it. */
export function FreshBiscuit({ icon, className }: { icon: Icon; className?: string }) {
  const Sign = icons[icon];
  return (
    <span aria-hidden="true" className={cn("relative grid size-12 shrink-0 place-items-center", className)}>
      <svg viewBox="-500 -500 1000 1000" className="absolute inset-0 size-full overflow-visible">
        <path d={OUTLINE} transform="translate(0 30)" className="fill-(--biscuit-shade)" />
        <path d={OUTLINE} transform="translate(0 14)" fill="#6a391a" />
        <path d={OUTLINE} fill="#8a4d26" />
        <path d={PEARLS} fill="#fff6ea" />
      </svg>
      <Sign className="relative size-[46%] text-[#fff6ea]" strokeWidth={2.4} />
    </span>
  );
}
