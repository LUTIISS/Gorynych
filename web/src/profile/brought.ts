import type { Repeat, Usual } from "@/api/types";

/** What has come with a profile and waits for its moment. It comes from a file, so its shape is looked at. */
type Things = Readonly<Record<string, unknown>>;

const NONE: never[] = [];

/** The same list for the same value, so that it can be read from the store. */
function kept<T>(read: (value: unknown[]) => T[]): (value: unknown) => T[] {
  const known = new WeakMap<object, T[]>();
  return (value) => {
    if (!Array.isArray(value)) return NONE;
    if (!known.has(value)) known.set(value, read(value));
    return known.get(value)!;
  };
}

const things = (value: unknown[]) => value.filter((one): one is Things => typeof one === "object" && one !== null);
const providers = ["claude", "codex", "antigravity"];

/** Whom the person takes most often, for the first chat on a new Mac. */
export const readUsual = kept((value) =>
  things(value).flatMap(({ provider, model }): Usual[] =>
    providers.includes(provider as string) ? [{ provider: provider as Usual["provider"], ...(typeof model === "string" && { model }) }] : [],
  ),
);

export type Idea = Pick<Repeat, "text" | "rule">;

/** What was said by the clock elsewhere. */
export const readIdeas = kept((value) =>
  things(value).flatMap(({ text, rule }): Idea[] => {
    const { kind, minutes, time, days } = (rule ?? {}) as Things;
    if (typeof text !== "string" || !text.trim()) return [];
    if (kind === "every" && typeof minutes === "number") return [{ text, rule: { kind, minutes } }];
    const isWhen = kind === "at" && typeof time === "string" && Array.isArray(days) && days.every((day) => typeof day === "number");
    return isWhen ? [{ text, rule: { kind, time, days: days as number[] } }] : [];
  }),
);

/** The names of folders with context, never where they are. */
export const readHints = kept((value) => value.filter((one): one is string => typeof one === "string"));
