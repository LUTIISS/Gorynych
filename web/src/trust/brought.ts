import type { BroughtKind, BroughtThing } from "@/api/types";
import { text } from "@/text";

/** The kinds in the order in which they are counted: what runs by itself comes first. */
const KINDS: BroughtKind[] = ["hook", "helper", "server", "plugin", "skill", "variables", "rights", "settings", "unreadable"];
const COMMANDS: BroughtKind[] = ["hook", "helper", "server", "plugin", "skill"];

/** "2 хука и сервер docs". What is allowed already is left out as long as there is something new. */
export function sumUp(things: readonly BroughtThing[]): string {
  const parts = KINDS.flatMap((kind) => {
    const all = things.filter((thing) => thing.kind === kind);
    return all.length > 0 ? [text.trust.sum[kind](all.length, all[0]!.name)] : [];
  });
  return text.trust.all(parts);
}

/** Something was allowed here before, and this has come since. */
export const isChanged = (things: readonly BroughtThing[]) => things.some(({ isNew }) => isNew) && things.some(({ isNew }) => !isNew);

/** The one sentence of the question. */
export function question(things: readonly BroughtThing[]): string {
  const fresh = things.filter(({ isNew }) => isNew);
  const what = sumUp(fresh);
  if (isChanged(things)) return text.trust.changed(what);
  return fresh.some(({ kind }) => COMMANDS.includes(kind)) ? text.trust.runs(what) : text.trust.sets(what);
}

/** What is worse about it than about the others, in one sentence. */
export function graveOf({ isGrave, isNew, kind }: BroughtThing): string | undefined {
  if (!isGrave) return undefined;
  const { grave, graveNow } = text.trust;
  return (isNew ? grave : graveNow)[kind === "hook" ? "answers" : "address"];
}

/** The names come from the folder of a stranger, and one of them may be called `constructor`. */
const own = <T>(all: Record<string, T>, name: string): T | undefined => (Object.hasOwn(all, name) ? all[name] : undefined);

const NAMED: BroughtKind[] = ["helper", "rights", "plugin"];

/** What stands over a command in the list. */
export function titleOf({ kind, name }: BroughtThing): string {
  const words = text.trust;
  if (kind !== "hook") return (NAMED.includes(kind) ? own(words.known, name) : undefined) ?? words.kinds[kind](name);
  const [event = "", of] = name.split(/: (.*)/s);
  return words.kinds.hook(own(words.when, event)?.(of) ?? name);
}

/** The path of a file as one sees it from the folder. */
export const placeIn = (folder: string, file: string) => (file.startsWith(`${folder}/`) ? file.slice(folder.length + 1) : file);
