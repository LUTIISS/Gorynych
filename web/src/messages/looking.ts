import { useMemo } from "react";
import { lookAtWay } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, ChatEvent, Versions, View } from "@/api/types";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";

/** Another version of a chat, on the screen of this page only. Whoever works in the one that counts goes on meanwhile. */
interface Look {
  way: string;
  view: View;
  /** The state of the chat that it is another version of (`Chat.turned`). */
  turned: number;
}

const looks = createStore<Readonly<Record<string, Look>>>({});

let asked = 0;

/** Shows this version. An empty name leads back to the one that counts. */
export async function lookAt(chat: Chat, way: string) {
  asked += 1;
  const mine = asked;
  if (way === "") return leaveLook(chat.id);
  try {
    const view = await lookAtWay(chat.id, way);
    // Somebody who presses quickly wants the last one.
    if (mine === asked) looks.set({ ...looks.get(), [chat.id]: { way, view, turned: chat.turned ?? 0 } });
  } catch (error) {
    if (mine === asked) showNotice(text.ways.failed(problemText(error)));
  }
}

export function leaveLook(chatId: string) {
  const { [chatId]: _left, ...others } = looks.get();
  if (_left) looks.set(others);
}

const none: ChatEvent[] = [];
const one: Versions[] = [];

interface Shown {
  events: ChatEvent[];
  versions: Versions[];
  /** The version that is looked at, when it is not the one that counts. */
  way?: string;
}

/**
 * What the page shows of a chat. While it is read anew its former state stays on the screen, and so does a version of
 * that: whoever writes in an old version sees it go on, and nothing in between.
 */
export function useShown(chat: Chat | undefined): Shown {
  const history = useData((data) => (chat ? data.history[chat.id] : undefined));
  const look = useStore(looks, (all) => (chat ? all[chat.id] : undefined));
  // Whoever looks at a passage far up sees that, and another version of a message in it.
  const events = history?.far?.events ?? history?.events ?? none;
  const turned = history?.turned ?? 0;
  const versions = chat?.versions ?? one;
  return useMemo(() => {
    if (!look || look.turned !== turned) return { events, versions };
    const { view, way } = look;
    return { events: [...events.filter(({ seq }) => seq < view.from), ...view.events], versions: view.versions, way };
  }, [events, look, turned, versions]);
}

/** Only which version it is. */
export function useWay(chatId: string): string | undefined {
  const turned = useData((data) => data.history[chatId]?.turned ?? 0);
  return useStore(looks, (all) => (all[chatId]?.turned === turned ? all[chatId].way : undefined));
}
