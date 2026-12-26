import { useMemo } from "react";
import { runNow } from "@/clock/run";
import { placeOf } from "@/lib/chats";
import { type Combo, type ShortcutId, shortcuts } from "@/lib/keys";
import { inApp } from "@/lib/windows";
import { matches } from "@/lib/words";
import { useShowServers } from "@/servers/show";
import { settingsAddress } from "@/settings/map";
import { useData } from "@/state/data";
import { canDo, doIt, useKeysOf } from "@/state/shortcuts";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** Something that can be done or a page to go to, found by its name. */
export interface Command {
  name: string;
  keys?: Combo;
  /** Where it leads, or what it does. */
  to: string | (() => void);
}

const places: { name: string; to: string; keys?: ShortcutId }[] = [
  { name: text.nav.newChat, to: "/new", keys: "new-chat" },
  { name: text.nav.settings, to: "/settings", keys: "settings" },
  { name: text.sessions.title, to: "/sessions" },
  { name: text.nav.board, to: "/board" },
  { name: text.nav.accounts, to: "/accounts" },
  { name: text.nav.projects, to: "/projects" },
  { name: text.chronicle.title, to: settingsAddress("chronicle") },
  { name: text.context.connectLong, to: `${settingsAddress("context")}?open=folders&for=all` },
  { name: text.library.title, to: "/skills" },
  { name: text.library.add, to: "/skills?open=new-skill" },
  { name: text.profile.save, to: `${settingsAddress("profile")}?open=profile-save` },
  { name: text.profile.takeTitle, to: `${settingsAddress("profile")}?open=profile` },
  { name: text.nav.archive, to: "/chats?tab=archive" },
  { name: text.chats.trash, to: "/chats?tab=trash" },
];

/** Only what can be done right now: to stop somebody, somebody has to work. A window of one chat leads nowhere else. */
export function useCommands(words: string, alone: boolean): Command[] {
  const able = useStore(canDo, (handlers) => handlers);
  const keysOf = useKeysOf();
  const chats = useData((data) => data.chats);
  const repeats = useData((data) => data.repeats);
  const showServers = useShowServers();
  return useMemo(() => {
    if (!words.trim()) return [];
    const acts = shortcuts
      .filter(({ id, app }) => !app && id !== "search" && able.get(id)?.length)
      .map(({ id }): Command => ({ name: text.keys.names[id], keys: keysOf(id), to: () => doIt(id) }));
    const ways = places.map(({ name, to, keys }): Command => ({
      name,
      to,
      keys: keys && inApp() ? keysOf(keys) : undefined,
    }));
    if (showServers) acts.push({ name: text.left.all, to: showServers });
    // From the archive and from the trash nothing is said.
    const runs = repeats
      .filter(({ chatId }) => chats.some((chat) => chat.id === chatId && placeOf(chat) === "chats"))
      .map((repeat): Command => ({ name: text.clock.nowOf(repeat.text), to: () => void runNow(repeat) }));
    return [...acts, ...(alone ? [] : [...runs, ...ways])].filter(({ name }) => matches(name, words));
  }, [words, alone, able, keysOf, chats, repeats, showServers]);
}
