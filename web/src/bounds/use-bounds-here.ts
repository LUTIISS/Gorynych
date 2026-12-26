import type { Mode } from "@/api/types";
import { useOverlay } from "@/lib/overlay";
import { useInForce } from "@/state/bounds";
import { text } from "@/text";
import { type Chain, type InForce, subjectOf } from "./bounds";

/** What is said about them beside a field where somebody writes to agents, and the way to change them. */
export interface BoundsHere {
  /** "до черновика PR", to stand behind the name of a mode. Missing while there is no line. */
  upTo?: string;
  /** What the modes do here in which an agent goes on by itself, where that is not the same as everywhere. */
  hints: Partial<Record<Mode, string>>;
  /** For a line of a menu. */
  summary: string;
  /** Missing where there is no page that could show them, as on the slate on the desktop. */
  open?(): void;
}

export function useBoundsHere(chain: Chain): BoundsHere {
  const inForce = useInForce(chain);
  const overlay = useOverlay();
  const { upTo, fullWithout, auto } = text.bounds;
  const { finish, never, ownBranch } = inForce;
  const full = ownBranch ? text.bounds.full : { ...text.bounds.full, ...text.bounds.fullHere };
  const line = finish === "task" ? undefined : finish;
  const isHeld = line !== undefined || never.length > 0;
  return {
    upTo: line && upTo[line],
    hints: isHeld ? { full: line ? full[line] : fullWithout, auto } : {},
    summary: summaryOf(inForce),
    open: () => overlay.open("bounds", subjectOf(chain)),
  };
}

/** In two or three words what is set there. */
export function summaryOf({ finish, never, words }: InForce): string {
  const { upTo, onlyNever, onlyWords, none } = text.bounds;
  if (finish !== "task") return upTo[finish];
  if (never.length > 0) return onlyNever;
  return words.length > 0 ? onlyWords : none;
}
