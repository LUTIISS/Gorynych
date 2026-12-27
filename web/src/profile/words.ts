import type { Mode, ProfileInside, ProfileItem, ProfilePart, Provider, Rule, Sign } from "@/api/types";
import { ruleWords } from "@/clock/rule";
import { type Minds, thinks, wordsOf } from "@/mind/mind";
import { data } from "@/state/data";
import { readMinds } from "@/state/minds";
import { modeNames, providerNames, text } from "@/text";
import { allParts, type Choice, counted, NEVER } from "./choice";

const words = text.profile;

/** "12 фраз, 3 роли и вид". */
export const takenWords = (parts: Partial<Record<ProfilePart, number>>): string =>
  words.join(allParts.flatMap((part) => (parts[part] ? [words.counted[part](parts[part])] : [])));

/** A button that says what it does. With more than a few parts nobody would read it to the end. */
export function button(choice: Choice, inside: ProfileInside): string {
  const parts = counted(choice, inside);
  if (parts.length === 0) return words.takeNothing;
  return parts.length > 4 ? words.takeChosen : words.takeThese(takenWords(Object.fromEntries(parts)));
}

export function nameOf({ part, id, there }: ProfileItem): string {
  if (id === NEVER) return words.neverOffered((there as { count: number }).count);
  if (part === "skills") return (there as { name: string }).name;
  return words.names[id as keyof typeof words.names] ?? id;
}

const named = (names: Readonly<Record<string, string>>, value: unknown) => (typeof value === "string" ? names[value] : undefined);

/** "Claude Opus 5.6 · Max, Codex GPT-6 · High": as it will be here. */
function mindWords(minds: Minds): string | undefined {
  const { accounts } = data.get();
  const all = Object.entries(minds).map(([provider, mind]) => {
    const account = accounts.find((one) => one.provider === provider) ?? { provider: provider as Provider, models: [] };
    return [providerNames[account.provider], wordsOf(thinks(account, mind))].filter(Boolean).join(" ");
  });
  return all.join(", ") || undefined;
}

/** How a setting is called on this page. Of most of them there is no more to say than that they are there. */
function valueWords(id: string, value: unknown): string | undefined {
  const { themes, palettes, textSizes, languages } = text.setup;
  switch (id) {
    case "theme":
      return named(themes, value);
    case "palette":
      return named(palettes, value);
    case "text":
      return named(textSizes, value);
    case "language":
      return named(languages, value);
    case "mode":
      return named(modeNames, value);
    case "minds":
      return mindWords(readMinds(value));
    default:
      return undefined;
  }
}

/** The small line under the name. */
export function aboutOf({ part, id, how, there, here }: ProfileItem): string | undefined {
  if (id === NEVER) return undefined;
  if (part === "phrases") {
    const { own, sign } = there as { own?: boolean; sign?: Sign | null };
    return own ? words.fromOwn : sign ? text.bubbles.usually(text.bubbles.signs[sign]) : undefined;
  }
  if (part === "skills") return (there as { description: string }).description;
  if (part === "clock") return ruleWords(there as Rule);
  if (part === "roles") {
    const { mode } = there as { mode?: Mode };
    const other = how === "differs" ? words.otherWords : undefined;
    return [other, mode && words.withMode(modeNames[mode])].filter(Boolean).join(" ") || undefined;
  }
  const [theirs, ours] = [valueWords(id, there), valueWords(id, here)];
  if (how === "differs") return theirs && ours ? words.differs(ours, theirs) : words.differsSomehow;
  return theirs;
}

/** The Mac has found letters in it that no person sees. */
export const hasUnseen = ({ part, there }: ProfileItem) => (part === "roles" || part === "skills") && (there as { unseen?: boolean }).unseen === true;

/** What one reads before a yes: the words of a role or of a skill. */
export function readable({ part, there }: ProfileItem): string | undefined {
  if (part === "roles") return (there as { words: string }).words;
  if (part === "skills") return (there as { text: string }).text;
  return undefined;
}
