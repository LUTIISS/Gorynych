import { useMemo } from "react";
import { type Combo, type ShortcutId, shortcuts } from "@/lib/keys";
import { inApp } from "@/lib/windows";
import { matches } from "@/lib/words";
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
  { name: text.context.place, to: "/settings#context" },
  { name: text.bounds.title, to: "/settings#bounds" },
  { name: text.context.connectLong, to: "/settings?open=folders&for=all#context" },
  { name: text.library.title, to: "/skills" },
  { name: text.library.add, to: "/skills?open=new-skill" },
  { name: text.nav.devices, to: "/devices" },
  { name: text.profile.title, to: "/settings#profile" },
  { name: text.profile.save, to: "/settings?open=profile-save#profile" },
  { name: text.profile.takeTitle, to: "/settings?open=profile#profile" },
  { name: text.copies.title, to: "/settings#copies" },
  { name: text.nav.archive, to: "/chats?tab=archive" },
  { name: text.chats.trash, to: "/chats?tab=trash" },
];

/** Only what can be done right now: to stop somebody, somebody has to work. A window of one chat leads nowhere else. */
export function useCommands(words: string, alone: boolean): Command[] {
  const able = useStore(canDo, (handlers) => handlers);
  const keysOf = useKeysOf();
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
    return [...acts, ...(alone ? [] : ways)].filter(({ name }) => matches(name, words));
  }, [words, alone, able, keysOf]);
}
