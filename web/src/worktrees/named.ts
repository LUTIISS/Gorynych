import { text } from "@/text";

/** So many names are read at a glance. */
const NAMES = 3;

/** `all`: how many there are, also when only a few of them are told. */
export function named(names: readonly string[], all: number): string {
  const first = names.slice(0, NAMES).join(", ");
  return all > NAMES ? text.worktrees.andMore(first, all - NAMES) : first;
}
