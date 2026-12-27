import { createStore, useStore } from "@/state/store";
import type { Draft } from "./dictation";
import type { Voice } from "./use-voice";

const NOBODY = createStore<Draft>({ words: "", isLoading: false });

/** What was understood until now of what is being said into a field. Undefined while nobody speaks into it. */
export function useSaid(voice: Voice | undefined): Draft | undefined {
  const draft = useStore(voice?.dictation.draft ?? NOBODY, (now) => now);
  const phase = voice?.phase.name;
  // After the last word it stays until the whole text takes its place.
  return phase === "recording" || (phase === "writing" && draft.words !== "") ? draft : undefined;
}
