import { useOverlay } from "@/lib/overlay";
import { useInForce } from "@/state/bounds";
import { modeHints, text } from "@/text";
import { type Chain, subjectOf } from "./bounds";

/** What is said about them beside a field where somebody writes to agents, and the way to change them. */
export interface BoundsHere {
  /** "до черновика PR", to stand behind the name of a mode. Missing while there is no line. */
  upTo?: string;
  /** What the mode that asks about nothing does here. */
  full: string;
  /** For a line of a menu. */
  summary: string;
  open(): void;
}

export function useBoundsHere(chain: Chain): BoundsHere {
  const { finish, words } = useInForce(chain);
  const overlay = useOverlay();
  const { upTo, full, onlyWords, none } = text.bounds;
  const line = finish === "task" ? undefined : finish;
  return {
    upTo: line && upTo[line],
    full: line ? full[line] : modeHints.full,
    summary: line ? upTo[line] : words.length > 0 ? onlyWords : none,
    open: () => overlay.open("bounds", subjectOf(chain)),
  };
}
