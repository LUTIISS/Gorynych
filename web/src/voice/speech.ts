import { dropSpeech, getReadyToHear, type Spoken, sendSpeech } from "@/api/calls";
import { guessDeviceName } from "@/lib/device";
import { TOUCH } from "@/lib/hooks";
import { newKey } from "@/lib/key";
import { language } from "@/lib/language";
import { inApp } from "@/lib/windows";
import { data } from "@/state/data";
import { keepDraft, NEW, readDraft } from "@/state/drafts";
import { holdsBack } from "@/state/luggage";
import { editNewChat, newChatDraft } from "@/state/new-chat";
import { showNotice } from "@/state/notice";
import { oneOf, setting, words as written } from "@/state/settings";
import { createStore } from "@/state/store";
import { text } from "@/text";
import { createDictation, type Dictation, type Draft, type Why } from "./dictation";
import { wantedMicrophone } from "./microphones";
import { isRefusal, reasonOf } from "./reason";
import { canRecord, record, type Watcher } from "./recorder";
import { createSender, type Sender } from "./sender";
import { namesToHear, withWords } from "./words";

export const languages = ["ru", "en", "auto"] as const;
/** Whoever reads English may well speak something else. Until they say what it is, the model finds out. */
export const readLanguage = oneOf(languages, language === "ru" ? "ru" : "auto");

/** A field for messages, as the voice sees it. */
export interface Composer {
  /** The id of the chat, or `NEW`. */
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

/** Which microphone it is. `isMute`: nothing at all comes from it, so it is switched off, or somebody else has it. */
export const listening = createStore({ name: "", isMute: false });

const watcher: Watcher = {
  listens: (name) => listening.set({ name, isMute: false }),
  mute: (isMute) => listening.set({ ...listening.get(), isMute }),
  refused: (name, instead) => showNotice(text.voice.microphone.refused(name, instead)),
};

/** The window that offers to fetch the model. */
export const offer = createStore(false);

/** The one on the screen. There is never more than one. */
let composer: Composer | undefined;
const names = new Map<string, string[]>();
const dictations = new Map<string, Dictation>();
holdsBack(() => [...dictations.values()].some((dictation) => dictation.isHolding()));

/** A microphone hears what goes on around this page. */
export const isListening = () => [...dictations.values()].some(({ phase }) => /^(starting|recording)$/.test(phase.get().name));

/** Every place has its own: while one chat waits for its words, one may speak in another. */
export function dictationOf(place: string): Dictation {
  const known = dictations.get(place);
  if (known) return known;
  let sender: Sender | undefined;
  const dictation = createDictation({
    record(follower, calledOff) {
      sound.set({ level: 0, seconds: 0 });
      listening.set({ name: "", isMute: false });
      // The Mac loads the model before the first word. If it does not, the words only come later.
      getReadyToHear().catch(() => {});
      const words = namesToHear(setting("voiceWords", written()), names.get(place) ?? []);
      sender = toTheMac({ language: setting("voiceLanguage", readLanguage), words }, follower.understood, calledOff);
      const wanted = { get: wantedMicrophone, subscribe: data.subscribe };
      return record({ ...follower, ...watcher, said: sender.push }, wanted, calledOff);
    },
    hear: (calledOff) => sender!.finish(calledOff),
    write: (words) => deliver(place, words),
    reason: whyNot,
    heard: (level, seconds) => sound.set({ level, seconds }),
  });
  dictations.set(place, dictation);
  return dictation;
}

export const whyNot = (error: unknown): Why => ({
  problem: reasonOf(error, { app: inApp(), mac: guessDeviceName(navigator) === text.deviceNames.mac }),
  inSettings: inApp() && isRefusal(error),
});

/** All pieces of one dictation go there under one name. */
function toTheMac(spoken: Spoken, understood: (draft: Draft) => void, calledOff: AbortSignal): Sender {
  const dictation = newKey();
  calledOff.addEventListener("abort", () => void dropSpeech(dictation).catch(() => {}));
  return createSender(
    (piece, signal) => sendSpeech(dictation, piece, spoken, signal),
    ({ text, loading = false }) => understood({ words: text, isLoading: loading }),
    calledOff,
  );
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

/** Where one writes is where Enter and Escape are heard. */
export const backToTheField = () => composer?.focus();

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
