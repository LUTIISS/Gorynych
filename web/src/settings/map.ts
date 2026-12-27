import {
  Activity,
  AlarmClock,
  AppWindow,
  Bell,
  BookOpen,
  CircleDot,
  Cookie,
  Drama,
  Fence,
  Folder,
  Gauge,
  History,
  Keyboard,
  ListChecks,
  type LucideIcon,
  MessageSquareQuote,
  MessagesSquare,
  Mic,
  MonitorSmartphone,
  NotebookText,
  Shirt,
  Sparkles,
  SquareTerminal,
  SunMoon,
  UserRound,
} from "lucide-react";

/** Every setting there is has its place on one of these pages. In the order of what somebody wants to do, not of how it was built. */
export const groups = [
  { id: "own", sections: ["notices", "look", "wardrobe", "voice", "keys", "profile", "chronicle"] },
  { id: "agents", sections: ["chats", "bounds", "roles", "replies", "clock"] },
  { id: "knowledge", sections: ["projects", "context", "skills", "overview", "tasks"] },
  { id: "connected", sections: ["accounts", "devices", "terminal"] },
  { id: "app", sections: ["copies", "state", "fresh", "app"] },
] as const satisfies readonly { id: string; sections: readonly string[] }[];

export type SettingsGroup = (typeof groups)[number]["id"];
export type SettingsSection = (typeof groups)[number]["sections"][number];

export const icons: Record<SettingsSection, LucideIcon> = {
  notices: Bell,
  look: SunMoon,
  wardrobe: Shirt,
  voice: Mic,
  keys: Keyboard,
  profile: UserRound,
  chronicle: Cookie,
  chats: MessagesSquare,
  bounds: Fence,
  roles: Drama,
  replies: MessageSquareQuote,
  clock: AlarmClock,
  projects: Folder,
  context: NotebookText,
  skills: BookOpen,
  overview: ListChecks,
  tasks: CircleDot,
  accounts: Gauge,
  devices: MonitorSmartphone,
  terminal: SquareTerminal,
  copies: History,
  state: Activity,
  fresh: Sparkles,
  app: AppWindow,
};

export const HOME = "/settings";

/** These are places of their own, with more in them than settings. */
const elsewhere: Partial<Record<SettingsSection, string>> = {
  chronicle: "/chronicle",
  projects: "/projects",
  accounts: "/accounts",
};

export const isOwnPage = (section: SettingsSection) => section in elsewhere;

/** `line` is the setting on it that is meant: the page scrolls there and marks it for a moment. */
export const settingsAddress = (section: SettingsSection, line?: string) =>
  elsewhere[section] ?? `${HOME}/${section}${line ? `#${line}` : ""}`;

const all: readonly SettingsSection[] = groups.flatMap(({ sections }) => [...sections]);

export function sectionAt(path: string): SettingsSection | undefined {
  const [, home, id] = path.split("/");
  return `/${home}` === HOME ? all.find((section) => section === id && !isOwnPage(section)) : undefined;
}

/** What the sections were called while all of them stood on one page. Links to them lie in chats, in notes and in the app. */
const before: Record<string, SettingsSection> = { bubbles: "replies", health: "state" };

/** Where an address leads today that named a section with a hash: /settings#keys. */
export function movedTo(hash: string): SettingsSection | undefined {
  const id = hash.replace(/^#/, "");
  return before[id] ?? all.find((section) => section === id);
}
