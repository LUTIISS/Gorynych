import type { ActionName } from "@/api/types";

/** As the core calls a command, in both languages: an old chat keeps the words it was written with. */
const COMMANDS = ["Команда", "Command"];

/** An action as the person sees it. */
export interface Seen {
  /** In its line, beside the name. */
  words: string;
  /** All of it, where the line does not say that. */
  under?: string;
  /** The line is only the beginning of what lies under it. */
  isRepeated: boolean;
}

/**
 * A command says little to a person, so its line has what the agent says that it is for. This is only the word of the agent: what it has
 * really run lies under the line, to be read and to be taken along.
 */
export function seenOf({ name, title, about, whole }: Omit<ActionName, "id">): Seen {
  const isCommand = COMMANDS.includes(name);
  const under = whole ?? (about || isCommand ? title : "");
  return { words: about || title, under: under || undefined, isRepeated: isCommand && !about };
}
