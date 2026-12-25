import { setSettings, useSetting } from "@/state/settings";

/** A setting that the Mac reads as well: all that waits goes as one message. */
const TOGETHER = "together";
const isTogether = (value: unknown) => value === TOGETHER;

export const useIsJoined = () => useSetting("line", isTogether);
export const joinLine = (on: boolean) => void setSettings({ line: on ? TOGETHER : null });
