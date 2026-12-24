import { isLanguage, type Language, language } from "@/lib/language";
import { data } from "./data";
import { isHeldBack, isLeaving, loadAnew } from "./luggage";
import { createStore } from "./store";

const AGAIN = 250;
/** Whoever has just typed goes on in a moment, and a letter between two pages would be lost. */
const CALM = 2000;
/** A shorter wait is not worth a word. */
const PATIENCE = 1500;

type Field = HTMLInputElement | HTMLTextAreaElement;

const typed = new Set<Field>();
let typedAt = Number.NEGATIVE_INFINITY;

function onInput({ target }: Event) {
  if (!isForWords(target)) return;
  typedAt = performance.now();
  for (const field of typed) if (!field.isConnected) typed.delete(field);
  // A search is only a way to look at something, and is typed again in a moment.
  if (target.type !== "search") typed.add(target);
}

const isForWords = (target: EventTarget | null): target is Field =>
  target instanceof HTMLTextAreaElement ||
  (target instanceof HTMLInputElement && !["checkbox", "radio", "range", "file"].includes(target.type));

/** Words that would be gone with the page: nobody keeps them, and their field is still there. */
const isFillingIn = () =>
  [...typed].some((field) => field.isConnected && field.value !== "" && !field.closest("[data-kept]"));

/** The Mac speaks another language already, and something here still keeps the page from following. */
export const isLate = createStore(false);

/** The language of the Mac, if this page has begun with another one. */
function wantedLanguage(): Language | undefined {
  const { language: now } = data.get();
  return isLanguage(now) && now !== language ? now : undefined;
}

/**
 * All words of a page are chosen when it begins, so for another language it loads itself anew: at the same address, with
 * everything that was typed, and not before nothing is under way that would be lost.
 */
export function watchLanguage() {
  // A kept copy of the page may say another one, and whoever listens to it would hear it read in the wrong voice.
  document.documentElement.lang = language;
  document.addEventListener("input", onInput);
  let waiting: { since: number; timer: ReturnType<typeof setInterval> } | undefined;
  const look = () => {
    const wanted = wantedLanguage();
    if (wanted === undefined || isLeaving()) {
      clearInterval(waiting?.timer);
      waiting = undefined;
      return isLate.set(false);
    }
    const now = performance.now();
    waiting ??= { since: now, timer: setInterval(look, AGAIN) };
    if (now - typedAt < CALM || isFillingIn() || isHeldBack()) return isLate.set(now - waiting.since > PATIENCE);
    loadAnew(wanted);
  };
  data.subscribe(look);
}
