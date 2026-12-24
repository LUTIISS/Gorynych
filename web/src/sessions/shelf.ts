import { useEffect, useMemo, useState } from "react";
import { openSession, readSessions } from "@/api/calls";
import type { Chat, Session, Sessions } from "@/api/types";
import { placeOf } from "@/lib/chats";
import { useWhileSeen } from "@/lib/hooks";
import { newKey } from "@/lib/key";
import { change, data, putChat, useData } from "@/state/data";
import { readMode } from "@/state/new-chat";
import { setting } from "@/state/settings";
import { createShelves } from "@/state/shelves";
import { createOpener } from "./opening";
import { keyOf, withLive } from "./sessions";

const MINUTE = 60_000;

/** Programs have to start on the Mac to be asked, so nobody asks with every step from page to page. */
const FRESH = MINUTE / 2;

/** Stands for no project in particular. No id looks like this. */
const EVERYWHERE = "*";

const shelves = createShelves<Sessions>((of) => readSessions(of === EVERYWHERE ? undefined : of), FRESH);

function edit(update: (sessions: Session[], of: string) => Session[]) {
  for (const of of [EVERYWHERE, ...data.get().projects.map(({ id }) => id)]) {
    shelves.change(of, (held) => ({ ...held, sessions: update(held.sessions, of) }));
  }
}

// What begins and ends in a terminal is told at once, and every list that is held here learns it.
let heard = data.get().terminal;
data.subscribe(() => {
  const { terminal } = data.get();
  if (terminal === heard) return;
  heard = terminal;
  edit((sessions, of) => withLive(sessions, terminal.filter(({ projectId }) => of === EVERYWHERE || projectId === of)));
});

/** Which of them are here has changed for many at once. Only what somebody has looked at is asked for again. */
export function askAgain() {
  for (const of of [EVERYWHERE, ...data.get().projects.map(({ id }) => id)]) {
    if (shelves.get(of).value) void shelves.load(of, true);
  }
}

/** Everything that the programs have kept, of one project or from everywhere. */
export function useSessions(projectId: string | undefined) {
  const of = projectId ?? EVERYWHERE;
  const { value, isLoading, problem } = shelves.useOne(of);
  const wider = shelves.useAll()[EVERYWHERE]?.value?.sessions;
  const live = useData((data) => data.terminal);
  useWhileSeen(() => void shelves.load(of), 5 * MINUTE, of);
  // Until the answer is there: what is known from everywhere, or at least what is open right now.
  const sessions = useMemo(
    () => value?.sessions ?? (wider ?? live).filter((one) => !projectId || one.projectId === projectId),
    [value, wider, live, projectId],
  );
  return {
    sessions,
    /** What could be added at once. Known with the first answer, and the same in all of them. */
    offer: value?.offer,
    problems: value?.problems ?? [],
    isWhole: value !== undefined,
    isLoading,
    problem,
    again: () => void shelves.load(of, true),
  };
}

/** One of them by its key, wherever it is known from. After a reload nothing is, and then the Mac is asked. */
export function useSession(key: string | null) {
  const all = shelves.useAll();
  const live = useData((data) => data.terminal);
  const session = useMemo(() => {
    const held = Object.values(all).flatMap(({ value }) => value?.sessions ?? []);
    return [...held, ...live].find((one) => keyOf(one) === key);
  }, [all, live, key]);
  const isMissing = key !== null && session === undefined;
  const [isAsked, setAsked] = useState(false);
  useEffect(() => {
    if (!isMissing) return;
    void shelves.load(EVERYWHERE, true);
    setAsked(true);
  }, [isMissing, key]);
  const { isLoading = false, problem } = all[EVERYWHERE] ?? {};
  return {
    session,
    isLooking: isMissing && (!isAsked || isLoading),
    problem,
    again: () => void shelves.load(EVERYWHERE, true),
  };
}

/** The chat it goes on in. One that was thrown away or erased does not keep it. */
export const chatOf = ({ chatId }: Session, chats: Chat[]): Chat | undefined =>
  chatId === undefined ? undefined : chats.find((chat) => chat.id === chatId && placeOf(chat) !== "trash");

/** What is open in a terminal and has no row of its own among the chats yet. */
export function useInTerminal(): Session[] {
  const live = useData((data) => data.terminal);
  const chats = useData((data) => data.chats);
  return useMemo(
    () =>
      live.filter((one) => {
        const chat = chatOf(one, chats);
        return !chat || placeOf(chat) !== "chats";
      }),
    [live, chats],
  );
}

export const opener = createOpener({
  open: openSession,
  newKey,
  mode: () => setting("mode", readMode),
  opened(session, chat) {
    putChat(chat);
    const here = (all: Session[]) =>
      all.map((one) => (keyOf(one) === keyOf(session) ? { ...one, chatId: chat.id } : one));
    edit(here);
    change(({ terminal }) => ({ terminal: here(terminal) }));
  },
});
