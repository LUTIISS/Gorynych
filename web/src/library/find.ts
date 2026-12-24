import type { Kept, Provider } from "@/api/types";
import { locale } from "@/lib/language";
import { matches, plain } from "@/lib/words";

/** The person's own ones, and not those of a project. No id of a project looks like this. */
export const YOURS = "*";

export const orders = ["name", "change"] as const;
export type Order = (typeof orders)[number];

export interface Wanted {
  words?: string;
  program?: Provider;
  /** `YOURS` or the id of a project. */
  of?: string;
  /** Copies that have gone apart, or what was deleted. */
  kind?: "apart" | "gone";
  order?: Order;
}

const all = ["claude", "codex", "antigravity"] as const satisfies Provider[];

/** Everybody who reads it somewhere, always in one order. */
export const programsOf = ({ places }: Pick<Kept, "places">): Provider[] =>
  all.filter((program) => places.some(({ programs }) => programs.includes(program)));

const byName = (a: Kept, b: Kept) => a.name.localeCompare(b.name, locale) || a.id.localeCompare(b.id);
const byChange = (a: Kept, b: Kept) => b.changedAt.localeCompare(a.changedAt) || byName(a, b);

/** A name says more than a description, and its beginning more than its middle. */
function rank({ name, description }: Kept, words: string): number | undefined {
  const wanted = plain(words.trim().replace(/^\//, ""));
  if (plain(name).startsWith(wanted)) return 0;
  if (matches(name, wanted)) return 1;
  return matches(`${name} ${description}`, wanted) ? 2 : undefined;
}

/** What was deleted is shown only to whoever asks for it. */
export function findKept(skills: Kept[], { words = "", program, of, kind, order = "name" }: Wanted): Kept[] {
  const found = skills.flatMap((skill) => {
    if ((kind === "gone") !== (skill.gone === true) || (kind === "apart" && !skill.apart)) return [];
    if (program && !programsOf(skill).includes(program)) return [];
    if (of && (skill.projectId ?? YOURS) !== of) return [];
    const place = rank(skill, words);
    return place === undefined ? [] : [{ skill, place }];
  });
  const compare = order === "change" ? byChange : byName;
  return found.toSorted((a, b) => a.place - b.place || compare(a.skill, b.skill)).map(({ skill }) => skill);
}
