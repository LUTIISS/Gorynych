import type { Own } from "@/slash/find";
import { text } from "@/text";
import { type Choices, choose, pressOf } from "./mind";
import type { Subject } from "./subject";

/** "/model" and "/effort" open the choice, and with a word behind them they make it: for everybody here who has that. */
export function mindsBySlash(subjects: Subject[], onChoose: (minds: Choices) => void, onOpen: () => void): Own[] {
  const words = text.mind.calls;
  const by = (what: "model" | "effort"): Own => ({
    name: what,
    ...words[what],
    run(rest) {
      const chosen = subjects.flatMap(({ id, own, usual, program, now }) => {
        const press = pressOf(what, rest, program, now);
        return press ? [[id, choose(own, usual, press)] as const] : [];
      });
      if (chosen.length > 0) onChoose(Object.fromEntries(chosen));
      else onOpen();
    },
  });
  return subjects.length > 0 ? [by("model"), by("effort")] : [];
}
