/**
 * What a page takes along when it loads itself anew, for example to speak another language: words that were typed and not
 * sent. They lie in the state of this step in the history of the tab, from the last moment of the old page to the first
 * of the new one. No storage of the browser keeps anything of them.
 */
interface Luggage {
  /** The file of the page that has packed it. Another version may mean something else by the same names. */
  by: string;
  language: string;
  things: Record<string, unknown>;
}

const SELF = import.meta.url;

function unpack(): Luggage | undefined {
  if (typeof window === "undefined") return undefined;
  const { luggage, ...state } = (window.history.state ?? {}) as { luggage?: Luggage };
  if (luggage) window.history.replaceState(state, "");
  return luggage;
}

const brought = unpack();

/** The language this page was loaded for. The page itself may still say another one: a kept copy of it is older. */
export const broughtLanguage = brought?.language;

const packers = new Map<string, () => unknown>();

/** For whoever holds typed words: `pack` is asked in the last moment of this page. Returns what the page before has packed. */
export function takesAlong<T>(name: string, pack: () => T): T | undefined {
  packers.set(name, pack);
  return (brought?.by === SELF ? brought.things[name] : undefined) as T | undefined;
}

const holders = new Set<() => boolean>();

/** For whoever may have something under way that cannot be taken along. */
export const holdsBack = (isBusy: () => boolean) => void holders.add(isBusy);

export const isHeldBack = () => [...holders].some((isBusy) => isBusy());

let leaving = false;

/** Everything is packed, so nobody has to be asked whether the page may go. */
export const isLeaving = () => leaving;

export function loadAnew(language: string) {
  const things = Object.fromEntries([...packers].map(([name, pack]) => [name, pack()]));
  const luggage: Luggage = { by: SELF, language, things };
  window.history.replaceState({ ...window.history.state, luggage }, "");
  leaving = true;
  window.location.reload();
}
