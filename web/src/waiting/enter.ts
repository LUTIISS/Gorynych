import { showCombo } from "@/lib/keys";
import { setSettings, useSetting } from "@/state/settings";

/** What Enter does while somebody is at work: into the line, or into the running work. With Command it is the other one. */
const NOW = "now";
const isNow = (value: unknown) => value === NOW;

const ENTER = showCombo("Enter").trim();
const WITH_COMMAND = showCombo("mod+Enter");

/** `line` and `now` are the keys for each of the two, ready to be shown. */
export function useEnter() {
  const saysNow = useSetting("enter", isNow);
  return {
    saysNow,
    line: saysNow ? WITH_COMMAND : ENTER,
    now: saysNow ? ENTER : WITH_COMMAND,
    swap: () => void setSettings({ enter: saysNow ? null : NOW }),
  };
}
