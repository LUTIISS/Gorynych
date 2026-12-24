import { getReadyToHear, hear } from "@/api/calls";
import { guessDeviceName } from "@/lib/device";
import { TOUCH } from "@/lib/hooks";
import { data } from "@/state/data";
import { keepDraft, readDraft } from "@/state/drafts";
import { editNewChat, newChatDraft } from "@/state/new-chat";
import { oneOf, setting, words as written } from "@/state/settings";
import { createStore } from "@/state/store";
import { text } from "@/text";
import { createDictation, type Dictation } from "./dictation";
import { reasonOf } from "./reason";
import { canRecord, record } from "./recorder";
import { namesToHear, withWords } from "./words";

/** The place of the form of a new chat. Every other place is the id of a chat. */
export const NEW = "new";

export const languages = ["ru", "en", "auto"] as const;

/** A field for messages, as the voice sees it. */
export interface Composer {
  place: string;
  /** Names that are likely to be said here. */
  names(): string[];
  /** There is a field to write into. In a chat where nobody is left there is none. */
  isOpen(): boolean;
  /** Puts words into the field. */
  write(words: string): void;
  /** So that Enter and Escape are at hand while one speaks. */
  focus(): void;
}

/** How loud it is right now, and how long it has been going on. Changes twenty times a second. */
export const sound = createStore({ level: 0, seconds: 0 });

/** The window that offers to fetch the model. */
export const offer = createStore(false);

/** The one on the screen. There is never more than one. */
let composer: Composer | undefined;
const names = new Map<string, string[]>();
const dictations = new Map<string, Dictation>();

/** Every place has its own: while one chat waits for its words, one may speak in another. */
export function dictationOf(place: string): Dictation {
  const known = dictations.get(place);
  if (known) return known;
  const dictation = createDictation({
    record(listener, calledOff) {
      sound.set({ level: 0, seconds: 0 });
      // The Mac loads the model while the person speaks. If it does not, the words only come later.
      getReadyToHear().catch(() => {});
      return record(listener, calledOff);
    },
    async hear(recorded, calledOff) {
      const language = setting("voiceLanguage", oneOf(languages, "ru"));
      const said = namesToHear(setting("voiceWords", written()), names.get(place) ?? []);
      return (await hear(recorded, language, said, calledOff)).text;
    },
    write: (words) => deliver(place, words),
    reason: (error) =>
      reasonOf(error, {
        app: document.documentElement.hasAttribute("data-app"),
        mac: guessDeviceName(navigator) === text.deviceNames.mac,
      }),
    heard: (level, seconds) => sound.set({ level, seconds }),
  });
  dictations.set(place, dictation);
  return dictation;
}

/** Whoever has gone to another chat finds the words in the draft of this one. */
function deliver(place: string, words: string) {
  if (composer?.place === place && composer.isOpen()) composer.write(words);
  else if (place === NEW) editNewChat({ words: withWords(newChatDraft.get().words, words) });
  else keepDraft(place, withWords(readDraft(place), words));
}

/** A composer comes to the screen. Returns the way to take it away. */
export function enter(next: Composer): () => void {
  composer = next;
  const { place } = next;
  const gone = new AbortController();
  // The page is closed. Nobody is there to listen to, nor to write for.
  window.addEventListener("pagehide", () => dictationOf(place).cancel(), { signal: gone.signal });
  // A phone cuts the microphone off when the page is put away. What was said until then is not lost.
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden && matchMedia(TOUCH).matches) endRecording(place);
    },
    { signal: gone.signal },
  );
  return () => {
    gone.abort();
    names.set(place, next.names());
    if (composer === next) composer = undefined;
    // Nobody wants to be listened to in a chat they have left.
    endRecording(place);
  };
}

function endRecording(place: string) {
  void dictationOf(place).finish();
}

/** What the button does, and the key: begins, or ends what has begun. Tells whether something has begun. */
export function press(): boolean {
  if (!composer?.isOpen() || !canRecord()) return false;
  const { place } = composer;
  const dictation = dictationOf(place);
  names.set(place, composer.names());
  switch (dictation.phase.get().name) {
    case "starting":
    case "recording":
      void dictation.finish();
      return false;
    case "writing":
      return false;
    case "problem":
      void dictation.again();
      return false;
  }
  if (!data.get().voice.ready) {
    offer.set(!offer.get());
    return false;
  }
  offer.set(false);
  composer.focus();
  void dictation.begin();
  return true;
}

/** The hand has let go of the key. */
export function release() {
  if (composer) endRecording(composer.place);
}
