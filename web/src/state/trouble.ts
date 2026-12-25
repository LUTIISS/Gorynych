import { tellTrouble } from "@/api/calls";

/** Something of the page has broken. Not a word of a chat is in it: it is copied, sent to whoever repairs it, and kept in a log. */
export interface Trouble {
  /** Which part of the page, in a short word of ours: "thread", "answer". */
  where: string;
  /** What the browser says. */
  what: string;
  /** Where in the program, without the address of this Mac. */
  trace: string;
}

const LONGEST = { what: 300, trace: 6000 };

export function troubleOf(where: string, error: unknown, parts = ""): Trouble {
  const isError = error instanceof Error;
  const what = isError ? `${error.name}: ${error.message}` : String(error);
  const origin = globalThis.location?.origin;
  const trace = [isError ? error.stack : undefined, parts].filter(Boolean).join("\n");
  return {
    where,
    what: what.slice(0, LONGEST.what),
    trace: (origin ? trace.replaceAll(origin, "") : trace).slice(0, LONGEST.trace),
  };
}

/** By this at the end of its name the service knows the window of the app (apps/server/src/guard.rs). It is a key. */
const KEY = / Gorynych\/\S*/;

/** For whoever repairs it: the same, with what this was seen in. */
export function detailsOf({ where, what, trace }: Trouble, version = "", browser = globalThis.navigator?.userAgent ?? ""): string {
  return [`Gorynych ${version}`.trim(), `${where}: ${what}`, browser.replace(KEY, ""), "", trace.trim()].join("\n");
}

/** The one that is open on this page, by its address. */
export function chatHere(path = globalThis.location?.pathname ?? ""): string | undefined {
  return /^\/(?:chat|w)\/([\w-]+)/.exec(path)?.[1];
}

/** What breaks with every drawing would fill the log with the same words. */
const told = new Set<string>();

export function report(trouble: Trouble) {
  const chat = chatHere();
  const key = `${trouble.where} ${trouble.what} ${chat}`;
  if (told.has(key) || told.size >= 50) return;
  told.add(key);
  // The page is broken already, and nobody waits for this.
  tellTrouble({ ...trouble, chat }).catch(() => {});
}

/** What breaks outside of any drawing leaves the page as it is, and would never be heard of. */
export function watchTrouble() {
  window.addEventListener("error", ({ error, message }) => {
    // A browser says so when a page is laid out twice in one moment. Nothing is wrong then.
    if (!message.startsWith("ResizeObserver")) report(troubleOf("page", error ?? message));
  });
  window.addEventListener("unhandledrejection", ({ reason }) => report(troubleOf("promise", reason)));
}
