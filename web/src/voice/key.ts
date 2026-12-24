import { press, release } from "./speech";

/** Down for less than this, the keys begin, and end when they are pressed once more. For longer, one speaks while they are held. */
const HELD = 400;

const helpers = ["Meta", "Control", "Alt", "Shift"];

/** What the shortcut does. Called by its name from the search, it comes without keys, and then there is nothing to hold. */
export function speakByKey(event?: KeyboardEvent) {
  if (!press() || !event) return;
  const main = event.code;
  const since = performance.now();
  const over = new AbortController();
  const { signal } = over;
  const up = () => {
    over.abort();
    if (performance.now() - since > HELD) release();
  };
  // While Command is down, macOS does not tell that another key has come up. Then Command itself tells.
  const onKeyUp = ({ code, key }: KeyboardEvent) => {
    if (code === main || helpers.includes(key)) up();
  };
  window.addEventListener("keyup", onKeyUp, { capture: true, signal });
  // The person has gone to another program with the keys still down.
  window.addEventListener("blur", up, { signal });
}
