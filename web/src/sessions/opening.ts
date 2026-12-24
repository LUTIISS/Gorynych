import type { Opening } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, Mode, NewMember, Session } from "@/api/types";
import { createStore, type Store } from "@/state/store";
import { keyOf } from "./sessions";

/** What the machine needs from outside, so that tests can stand in for the Mac. */
export interface Wires {
  open(opening: Opening): Promise<Chat>;
  newKey(): string;
  /** How whoever goes on works when nobody has said so: as in every new chat. */
  mode(): Mode;
  /** It is here now, in this chat. */
  opened(session: Session, chat: Chat): void;
}

export interface Now {
  /** The conversation that is being opened. */
  busy?: string;
  /** Why the last one was not opened. */
  problem?: { of: string; words: string };
}

export interface Opener {
  now: Store<Now>;
  /** Resolves to the chat, or to nothing when it was not opened: then `now` says why. */
  open(session: Session, members?: NewMember[]): Promise<Chat | undefined>;
  /** What went wrong has been seen. */
  forget(): void;
}

/** One at a time: a long conversation takes seconds, and another press meanwhile is only impatience. */
export function createOpener({ open, newKey, mode, opened }: Wires): Opener {
  const now = createStore<Now>({});
  let last: { key: string; content: string } | undefined;

  return {
    now,
    async open(session, members) {
      if (now.get().busy) return undefined;
      const { provider, accountId, id } = session;
      const wish = { provider, accountId, id, ...(members ? { members } : { mode: mode() }) };
      // The same wish again keeps its key: the answer may have been lost on the way, and the chat may be there.
      const content = JSON.stringify(wish);
      last = last?.content === content ? last : { key: newKey(), content };
      now.set({ busy: keyOf(session) });
      try {
        const chat = await open({ key: last.key, ...wish });
        opened(session, chat);
        last = undefined;
        now.set({});
        return chat;
      } catch (error) {
        now.set({ problem: { of: keyOf(session), words: problemText(error) } });
        return undefined;
      }
    },
    forget: () => now.get().problem && now.set({}),
  };
}
