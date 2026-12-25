import { useMemo } from "react";
import { timesOf } from "@/clock/times";
import type { Apart } from "@/lib/chats";
import { data, useData } from "@/state/data";
import { list, setSettings, setting, unlessNo, useSetting } from "@/state/settings";

const [PINS, APART] = ["pinnedChats", "clockApart"];

/** What stands over the projects in the list of chats: what the person has pinned, and where the clock speaks. */
export function useApart(): Apart {
  const kept = useSetting(PINS, list);
  const isApart = useClockApart();
  const repeats = useData((data) => data.repeats);
  return useMemo(() => ({ kept, byClock: isApart ? timesOf(repeats) : undefined }), [kept, isApart, repeats]);
}

/** The same for those who only ask once. */
export const apartNow = (): Apart => ({
  kept: setting(PINS, list),
  byClock: setting(APART, unlessNo) ? timesOf(data.get().repeats) : undefined,
});

export const useIsPinned = (chatId: string) => useSetting(PINS, list).includes(chatId);

export function pinChat(chatId: string, pins: boolean) {
  const others = setting(PINS, list).filter((id) => id !== chatId);
  const next = pins ? [...others, chatId] : others;
  void setSettings({ [PINS]: next.length > 0 ? next : null });
}

/** The chats with a schedule stand in a group of their own, until the person wants them among the others. */
export const useClockApart = () => useSetting(APART, unlessNo);
export const setClockApart = (isApart: boolean) => void setSettings({ [APART]: isApart ? null : false });
