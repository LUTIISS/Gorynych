import { useData } from "@/state/data";
import { setSettings, useSetting } from "@/state/settings";
import { createStore, useStore } from "@/state/store";

/** The setting `meeting`: "done", or the chat that was begun in it, until the companion has been introduced there. */
export const DONE = "done";
export const readMeeting = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** It has begun, and goes on also when there is a project already. */
export const goesOn = createStore(false);

/** Whoever has a project or a chat has met him long ago, and whoever has left or finished does not see it again. */
export function useIsFirst(): boolean {
  const meeting = useSetting("meeting", readMeeting);
  const isBare = useData(({ ready, projects, chats }) => ready && projects.length === 0 && chats.length === 0);
  const isOn = useStore(goesOn, (on) => on);
  return meeting === undefined && (isOn || isBare);
}

export const endMeeting = () => void setSettings({ meeting: DONE });
