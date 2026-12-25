/**
 * What a page leaves to the next one in the same tab: words that were typed and are nowhere else. It may load itself anew, or be
 * thrown out of the memory of a phone while the Mac cannot be reached. They lie in the state of this step in the history of the
 * tab, from the moment the page is put away until somebody looks at it again. No storage of the browser keeps anything of them.
 */
interface Luggage {
  /** The file of the page that has packed it. Another version may mean something else by the same names. */
  by: string;
  /** Only of a page that loads itself anew for another one. */
  language?: string;
  things: Record<string, unknown>;
}

const SELF = import.meta.url;

const isBrowser = typeof window !== "undefined";

function unpack(): Luggage | undefined {
  if (!isBrowser) return undefined;
  const { luggage, ...state } = (window.history.state ?? {}) as { luggage?: Luggage };
  if (luggage) window.history.replaceState(state, "");
  return luggage;
}

const brought = unpack();

/** The language this page was loaded for. The page itself may still say another one: a kept copy of it is older. */
export const broughtLanguage = brought?.language;

const packers = new Map<string, () => unknown>();

/** For whoever holds typed words: `pack` is asked in what may be the last moment of this page. Returns what the one before has packed. */
export function takesAlong<T>(name: string, pack: () => T | undefined): T | undefined {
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

const isNothing = (thing: unknown) => thing === undefined || (typeof thing === "object" && Object.keys(thing ?? {}).length === 0);

function pack(language?: string) {
  const all = [...packers].map(([name, pack]) => [name, pack()] as const);
  const things = Object.fromEntries(all.filter(([, thing]) => !isNothing(thing)));
  // Something of an earlier farewell may still lie there: a link to a letter, and the page has stayed.
  if (language === undefined && isNothing(things)) return void unpack();
  const luggage: Luggage = { by: SELF, language, things };
  window.history.replaceState({ ...window.history.state, luggage }, "");
}

export function loadAnew(language: string) {
  pack(language);
  leaving = true;
  window.location.reload();
}

const farewells = new Set<() => void>();

/** For whoever has a last word to say, maybe more than once. It is asked before anything is packed. */
export const beforeLeaving = (say: () => void) => void farewells.add(say);

function putAway() {
  if (leaving) return;
  for (const say of farewells) say();
  pack();
}

if (isBrowser) {
  // A phone that puts a page away does not say whether it will ever be looked at again.
  document.addEventListener("visibilitychange", () => (document.hidden ? putAway() : unpack()));
  // Chrome gives the next page what stood in the history when the way there began, and at `pagehide` that is long over. Safari on
  // a phone knows only `pagehide`, and there it is still in time.
  for (const last of ["beforeunload", "pagehide"]) window.addEventListener(last, putAway);
  // Somebody looks at it again, or has decided to stay.
  for (const back of ["pageshow", "focus"]) window.addEventListener(back, unpack);
}
