import { EVERYWHERE } from "@/bounds/bounds";
import { useBoundsHere } from "@/bounds/use-bounds-here";
import { useBubbles } from "@/bubbles/settings";
import { readHow, readNames, SEEN } from "@/chronicle/known";
import { useCopies } from "@/copies/copies";
import { useStateWord } from "@/health/known";
import { useNow } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { ago } from "@/lib/time";
import { useKnownSkills } from "@/library/shelf";
import { here } from "@/news/here";
import { mayGetThrough } from "@/outside/use-outside";
import { useAgreed } from "@/overview/brief";
import { useWhose } from "@/project/whose";
import { useApp } from "@/settings/app-settings";
import type { SettingsSection } from "@/settings/map";
import { readNotices } from "@/settings/notices";
import { useData } from "@/state/data";
import { readPalette, readTheme } from "@/state/look";
import { readMode } from "@/state/new-chat";
import { outside } from "@/state/outside";
import { useSetting, words } from "@/state/settings";
import { useStore } from "@/state/store";
import { modeShortNames, text } from "@/text";

const now = text.setup.now;

const large = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** How things are at this moment, in a word or two. The page knows nearly all of it already. For the skills and the copies it asks. */
const values: Partial<Record<SettingsSection, () => string | undefined>> = {
  notices() {
    const kind = useSetting("notices", readNotices);
    const isHere = useStore(here, (state) => state);
    if (!onThisMac() && isHere !== "on") return isHere === "unknown" ? undefined : now.off;
    return text.setup.noticeKinds[kind];
  },
  look: () => text.setup.themes[useSetting("theme", readTheme)],
  wardrobe: () => text.setup.palettes[useSetting("palette", readPalette)],
  voice: () => (useData((data) => data.voice.ready) ? now.voiceOn : now.voiceOff),
  chronicle() {
    const isOff = useSetting("chronicle", readHow) === "off";
    const seen = useSetting(SEEN, readNames);
    return isOff ? now.chronicleOff : seen ? now.some(seen.length) : text.chronicle.fresh;
  },
  chats: () => modeShortNames[useSetting("mode", readMode)],
  // The setting with the largest consequence, in the words of the menu of the modes.
  bounds: () => large(useBoundsHere(EVERYWHERE).summary),
  roles: () => now.some(useData((data) => data.roles.length)),
  replies: () => now.some(useBubbles().length),
  clock: () => now.repeats(useData((data) => data.repeats.filter(({ on }) => on).length)),
  projects: () => now.some(useData((data) => data.projects.length)),
  skills() {
    const all = useKnownSkills(true);
    return all && now.some(all.filter(({ gone }) => !gone).length);
  },
  context: () => now.some(useData((data) => new Set([...data.sources, ...data.projects.flatMap(({ sources = [] }) => sources)]).size)),
  overview: () => (useAgreed() ? now.byItself : now.asked),
  tasks: () => text.setup.whose[useWhose() || "usual"],
  accounts: () => now.some(useData((data) => data.accounts.filter(({ status }) => status !== "not_installed").length)),
  devices() {
    const way = useStore(outside, (way) => way);
    return way && (mayGetThrough(way) ? now.open : now.closed);
  },
  terminal: () => (useSetting("bringNew", words()) ? now.byItself : now.asked),
  copies() {
    const list = useCopies().copies?.list;
    const time = useNow();
    return list && (list[0] ? ago(list[0].at, time) : now.some(0));
  },
  state: useStateWord,
  app: () => useApp().facts?.version,
};

export function Value({ of }: { of: SettingsSection }) {
  const read = values[of];
  return read ? <Shown read={read} /> : null;
}

function Shown({ read: useValue }: { read(): string | undefined }) {
  const value = useValue();
  return value === undefined ? null : <span className="max-w-full truncate text-muted-foreground tabular-nums">{value}</span>;
}
