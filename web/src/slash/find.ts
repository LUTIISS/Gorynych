import type { Provider, Skill } from "@/api/types";
import { plain } from "@/lib/words";

/** What a name may consist of. A path is no name: "/Users/me/a.png". */
const LETTERS = "\\p{Alphabetic}\\p{N}\\-_:.";
const typedName = new RegExp(`^[${LETTERS}]*$`, "u");
const wholeCall = new RegExp(`^/([${LETTERS}]+)(?=\\s|$)`, "u");

/** The letters of a name that is being typed after a slash at the very beginning, or undefined when none is. */
export function lettersAt(text: string, cursor: number): string | undefined {
  if (!text.startsWith("/") || cursor < 1) return undefined;
  const typed = text.slice(1, cursor);
  return typedName.test(typed) ? typed : undefined;
}

/** What a message calls, and what is said to it, as `split` in crates/core/src/skills.rs. */
export function callOf(text: string): { name: string; rest: string } | undefined {
  const [whole, name] = wholeCall.exec(text) ?? [];
  return whole !== undefined && name ? { name, rest: text.slice(whole.length) } : undefined;
}

/** The same place in the text, with the name in it taken. */
export const NAME_AND_SPACE = /^\/\S*\s?/;

/** The nearest first, as the core gives them. */
export const origins = ["project", "yours", "program"] as const satisfies Skill["from"][];

/** What can be called at a field: the skills, and what the field does by itself. */
export type Callable = Omit<Skill, "from"> & { from: Skill["from"] | "here" };

/** From here on a word says enough to look for it in a description. */
const ENOUGH = 3;

/** What the field does by itself. It is no message, and no agent hears of it. */
export interface Own {
  name: string;
  hint?: string;
  description: string;
  /** With what is written behind the name. */
  run(rest: string): void;
}

/**
 * The names that begin like that, then those that have it inside, then what is described by it. Equals keep their order. Without letters only the skills:
 * what the field does by itself has buttons beside it, and is here for whoever types it as in a terminal.
 */
export function findSkills<T extends Pick<Callable, "name" | "description" | "from">>(skills: T[], letters: string): T[] {
  if (!letters) return origins.flatMap((from) => skills.filter((skill) => skill.from === from));
  const wanted = plain(letters);
  const rank = ({ name, description }: T) => {
    const where = plain(name);
    if (where.startsWith(wanted)) return 0;
    if (where.includes(wanted)) return 1;
    return wanted.length >= ENOUGH && plain(description).includes(wanted) ? 2 : undefined;
  };
  return skills
    .flatMap((skill) => {
      const place = rank(skill);
      return place === undefined ? [] : [{ skill, place }];
    })
    .toSorted((one, other) => one.place - other.place)
    .map(({ skill }) => skill);
}

export const knows = (skill: Skill | undefined, provider: Provider): boolean =>
  !skill || skill.only.length === 0 || skill.only.includes(provider);
