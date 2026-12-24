import type { Mode } from "@/api/types";

/** For a menu: from the most careful one on, and apart from the others the one that asks about nothing. */
export const allModes: readonly Mode[] = ["ask", "edits", "auto", "plan", "program", "full"];

/** What a new chat begins with until the person has said otherwise. */
export const USUAL_MODE: Mode = "auto";

/** Shift+Tab goes round these, from the most careful one. "full" is never met on the way to another. */
const ROUND: readonly Mode[] = ["ask", "edits", "auto", "plan"];

/** The mode they all have, or undefined when they differ. */
export function commonMode(modes: Mode[]): Mode | undefined {
  const [first, ...others] = modes;
  return others.every((mode) => mode === first) ? first : undefined;
}

/** From "as configured", and when the modes differ, to the first: asking about everything is always safe. */
export function nextMode(current: Mode | undefined): Mode {
  const place = current === undefined ? -1 : ROUND.indexOf(current);
  return ROUND[(place + 1) % ROUND.length]!;
}
