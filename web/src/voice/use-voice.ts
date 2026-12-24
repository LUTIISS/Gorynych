import { useEffect, useId, useRef, useState } from "react";
import { TOUCH } from "@/lib/hooks";
import { setting, yes } from "@/state/settings";
import { useShortcut } from "@/state/shortcuts";
import { useStore } from "@/state/store";
import type { Dictation, Phase } from "./dictation";
import { speakByKey } from "./key";
import { putWords } from "./put-words";
import { canRecord } from "./recorder";
import { dictationOf, enter } from "./speech";

interface VoiceOptions {
  /** The id of the chat, or `NEW`. */
  place: string;
  /** Names that are likely to be said here. */
  names: string[];
  onChange(text: string): void;
  onSubmit(): void;
}

export interface Voice {
  /** For the field: this is how it is found. */
  id: string;
  phase: Phase;
  dictation: Dictation;
  /** The words that have just come. */
  written: string;
}

/** Lets one speak into a field for messages. It belongs with `VoiceBar` and `VoiceButton`. */
export function useVoice({ place, ...options }: VoiceOptions): Voice {
  const id = useId();
  const [last, setLast] = useState("");
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const field = () => document.getElementById(id) as HTMLTextAreaElement | null;
    return enter({
      place,
      names: () => latest.current.names,
      isOpen: () => field() !== null,
      write(words) {
        const box = field();
        if (!box) return;
        putWords(box, words, latest.current.onChange);
        setLast(words);
        // The words have to become a part of the message first.
        if (setting("voiceSends", yes)) setTimeout(() => latest.current.onSubmit());
      },
      focus() {
        const box = field();
        // On a touch screen it would bring up the keyboard.
        if (!box || box === document.activeElement || matchMedia(TOUCH).matches) return;
        box.focus({ preventScroll: true });
        // Nobody has put the cursor anywhere, and a draft begins with it at the very start.
        box.setSelectionRange(box.value.length, box.value.length);
      },
    });
  }, [id, place]);
  useShortcut("dictate", canRecord() ? speakByKey : undefined);

  const dictation = dictationOf(place);
  const phase = useStore(dictation.phase, (now) => now);
  return { id, dictation, phase, written: phase.name === "idle" ? last : "" };
}
