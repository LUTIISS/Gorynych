import { useSetting, words as written } from "@/state/settings";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { microphones, WANTED } from "./microphones";

interface Choice {
  /** Empty for the one of the system. */
  name: string;
  label: string;
  /** It was chosen once and is not there now. */
  isAway: boolean;
}

interface Choices {
  wanted: string;
  /** The one of the system first, then the others. The one that is wanted is always there. */
  choices: Choice[];
  /** The browser tells the names. */
  areNamed: boolean;
}

export function useMicrophones(): Choices {
  const names = useStore(microphones, (now) => now).map(({ name }) => name);
  const wanted = useSetting(WANTED, written());
  const areNamed = names.length > 0;
  const isMissing = wanted !== "" && !names.includes(wanted);
  const others = isMissing ? [wanted, ...names] : names;
  return {
    wanted,
    areNamed,
    choices: [
      { name: "", label: text.voice.microphone.system, isAway: false },
      ...others.map((name) => ({ name, label: name, isAway: areNamed && isMissing && name === wanted })),
    ],
  };
}
