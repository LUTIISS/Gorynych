import type { Account, Chat, HadMind, Level, Mind, Model, Provider } from "@/api/types";

/**
 * Which model works, and how hard it thinks. For the person that is one decision. What was chosen for one member counts first, then what they
 * usually want (the setting `minds`), then what the program does by itself. Only the model stays with a conversation that has begun: another one
 * would have to read all of it again. The core tells the programs by the same rule (crates/core/src/mind.rs), so the page can say beforehand what
 * will work.
 */

/** What there is to choose from. */
export type Program = Pick<Account, "provider" | "models" | "usual">;

/** What is usual for each program. */
export type Minds = Partial<Record<Provider, Mind>>;

export interface Thinks {
  /** Missing while its program has not said yet what there is, and for one that has left its list. */
  model?: Model;
  /** As it is called for people. */
  name?: string;
  level?: Level;
  /** The level that is wanted and that this model does not have. It takes the next one below. */
  lacks?: Level;
}

export const NOTHING: Mind = {};

/** How Claude Code calls its own choice in its list. A choice from before 0.17 may still have this name. */
const PROGRAMS_OWN = "default";

/** From the least on, as all three programs call them. */
const ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
const placeOf = (level: string) => ORDER.indexOf(level);

/** For one that no list explains any more. The programs say `xhigh` and mean the same. */
function levelCalled(id: string): Level {
  const words = id === "xhigh" ? "extra high" : id.replaceAll(/[-_]/g, " ");
  return { id, name: words.charAt(0).toUpperCase() + words.slice(1) };
}

/** The level itself, or the next one below it. */
function fitting(levels: Level[], wanted: string): Level | undefined {
  const own = levels.find(({ id }) => id === wanted);
  if (own || placeOf(wanted) === -1) return own;
  return levels.findLast(({ id }) => placeOf(id) !== -1 && placeOf(id) < placeOf(wanted)) ?? levels[0];
}

interface Known {
  model: Model;
  /** Up to 0.16 every level of Antigravity was a model of its own, and somebody may have chosen one. */
  level?: string;
}

/** By its name in the list, or by the one that the program gives it in its answers. */
export function modelOf(models: Model[], id: string): Known | undefined {
  const model = models.find((one) => one.id === id) ?? models.find(({ full }) => full === id);
  if (model) return { model };
  for (const one of models) {
    const level = one.levels?.find((level) => `${one.id}-${level.id}` === id);
    if (level) return { model: one, level: level.id };
  }
  return undefined;
}

const named = (id: string | undefined) => (id === PROGRAMS_OWN ? undefined : id || undefined);

/** The name that a model has in the list, however it was called. */
const listed = (models: Model[], id: string) => modelOf(models, id)?.model.id ?? id;

/** A choice by the names of the list, with the level apart also where it was a part of the name. */
function inParts(models: Model[], { model, effort }: Mind): Mind {
  const id = named(model);
  return id === undefined ? { effort } : { model: listed(models, id), effort: effort ?? modelOf(models, id)?.level };
}

/** `keeps`: what a conversation goes on with by itself. */
export function thinks({ provider, models, usual: programs }: Program, own: Mind, usual: Mind = NOTHING, keeps?: Mind): Thinks {
  const known = (id: string | undefined) => (id === undefined ? undefined : modelOf(models, id));
  const [chosen, usually] = [inParts(models, own), inParts(models, usual)];
  // The usual one may be one that this subscription does not have. What it has already stays, also when it has left the list.
  const forNew = models.length === 0 || known(usually.model) ? usually.model : undefined;
  const id = chosen.model ?? keeps?.model ?? forNew ?? programs;
  const found = known(id);
  const wanted = chosen.effort ?? usually.effort;
  // Codex and Antigravity keep the effort with the conversation. Claude Code looks into its settings each time.
  const kept = chosen.model === undefined && provider !== "claude" ? keeps?.effort : undefined;
  if (!found) return { name: id, level: wanted ? levelCalled(wanted) : undefined };
  const { model } = found;
  const { levels = [] } = model;
  const level = levels.length > 0 ? fitting(levels, wanted ?? kept ?? model.usual ?? "") : undefined;
  return { model, name: model.name, level, lacks: wanted && level && level.id !== wanted ? levelCalled(wanted) : undefined };
}

/** What the program has said that it works with. */
export function worksWith({ models }: Program, { model: id, effort }: Mind): Thinks {
  const model = id === undefined ? undefined : modelOf(models, id)?.model;
  const level = effort === undefined ? undefined : (model?.levels?.find((one) => one.id === effort) ?? levelCalled(effort));
  return { model, name: model?.name ?? id, level };
}

/** "Opus 5.6 · Max" */
export const wordsOf = ({ name, level }: { name?: string; level?: { name: string } }): string => [name, level?.name].filter(Boolean).join(" · ");

export const hasOwn = ({ model, effort }: Mind): boolean => named(model) !== undefined || effort !== undefined;

const clean = ({ model, effort }: Mind): Mind => ({ ...(named(model) && { model }), ...(effort && { effort }) });

/** Whose choice it is. */
export interface Whose {
  program: Program;
  /** What is chosen for this one. */
  own: Mind;
  /** What the person usually wants of this program. */
  usual: Mind;
  /** What its conversation goes on with by itself (api/types.ts). */
  keeps?: Mind;
}

/** What a new chat would begin with. */
export const usually = ({ program, usual }: Whose): Thinks => thinks(program, NOTHING, usual);

const keptBy = ({ program, keeps }: Whose) => (keeps?.model === undefined ? undefined : listed(program.models, keeps.model));

/** The model of a conversation that goes on with another one than a new chat would begin with. */
export function keptIn(whose: Whose): string | undefined {
  const kept = keptBy(whose);
  return kept === undefined || kept === usually(whose).model?.id ? undefined : kept;
}

/** Whether another model is to go on with a conversation than the one that it has. */
export const isAnew = (whose: Whose, now: Thinks): boolean => now.model !== undefined && ![undefined, now.model.id].includes(keptBy(whose));

/**
 * After a press. What this one would do anyway is no choice of its own: an effort goes along when the usual one changes, and so does the model
 * before the first message. After it the conversation keeps its model.
 */
export function choose(whose: Whose, press: Mind): Mind {
  const next = { ...whose.own, ...press };
  const [kept, usual] = [keptBy(whose), whose.usual];
  return clean({
    model: next.model === (kept ?? usual.model) ? undefined : next.model,
    effort: next.effort === usual.effort ? undefined : next.effort,
  });
}

/** Whether something else than usual was chosen for this one. The usual said once more is nothing else. */
export function differs({ program, own, usual }: Whose): boolean {
  const [chosen, usually] = [inParts(program.models, own), inParts(program.models, usual)];
  const isElse = (one: string | undefined, other: string | undefined) => one !== undefined && one !== other;
  return isElse(chosen.model, usually.model ?? program.usual) || isElse(chosen.effort, usually.effort);
}

/** Whether a new chat would begin with something else: that was chosen here, or the conversation has begun with another model. */
export const isElse = (whose: Whose): boolean => differs(whose) || (named(whose.own.model) === undefined && keptIn(whose) !== undefined);

/** What "as usual" chooses. A conversation keeps its model by itself, so there the usual one has to be named. */
export const asEver = (whose: Whose): Mind => (keptIn(whose) === undefined ? NOTHING : clean({ model: usually(whose).model?.id }));

/** What is seen here becomes the usual one. What nobody has chosen the program goes on deciding by itself. */
export function asUsual(whose: Whose, { model, level }: Thinks): Mind {
  const { program, own, usual } = whose;
  const kept = keptIn(whose);
  return clean({
    // One that has left the list is for nobody else.
    model: named(own.model) ?? (kept !== undefined && modelOf(program.models, kept) ? kept : usual.model),
    effort: own.effort ?? usual.effort ?? (level?.id === model?.usual ? undefined : level?.id),
  });
}

/** In how many chats those are who do something else, or did. */
export const chatsOf = (chats: Chat[], theirs: HadMind[]): number =>
  chats.filter(({ deletedAt, members }) => deletedAt === undefined && members.some(({ id }) => theirs.some((one) => one.id === id))).length;

/** By the id of whom they are for. What is empty is as usual. */
export type Choices = Record<string, Mind>;

/** A form with what was chosen for some of those in it. */
export const withMinds = <T extends Mind>(form: Record<string, T>, minds: Choices): Record<string, T> =>
  Object.fromEntries(
    Object.entries(form).map(([id, one]) => {
      const mind = minds[id];
      return [id, mind ? { ...one, model: mind.model, effort: mind.effort } : one];
    }),
  );

const said = (words: string) => words.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, "");

/**
 * "/effort max" and "/model sonnet 5.6": what these words choose for a program that has it, and undefined for one that has not. The first model
 * with such a name is the newest one.
 */
export function pressOf(what: "model" | "effort", words: string, program: Program, now: Thinks): Mind | undefined {
  const wanted = said(words);
  if (!wanted) return undefined;
  if (what === "effort") {
    const level = now.model?.levels?.find(({ id, name }) => said(id) === wanted || said(name) === wanted);
    return level && { effort: level.id };
  }
  const { models } = program;
  const model =
    models.find(({ id, name, full = "" }) => [id, name, full].some((one) => said(one) === wanted)) ?? models.find(({ name }) => said(name).includes(wanted));
  return model && { model: model.id };
}

/** The level that offers itself to whoever has never chosen: what the programs call the most. Above it is only what works in another way, with helpers. */
export function mostOf({ model, level }: Thinks): Level | undefined {
  const levels = model?.levels ?? [];
  const most = levels.find(({ id }) => id === "max") ?? levels.at(-1);
  const isBelow = levels.findIndex(({ id }) => id === level?.id) < levels.findIndex(({ id }) => id === most?.id);
  return isBelow ? most : undefined;
}

const FEW = 6;

/** The models that are seen before "more" is pressed: the programs name the new ones first. One single one is never hidden. */
export function firstOf(models: Model[], chosen: string | undefined): Model[] {
  const shown = models.filter(({ id }, place) => place < FEW || id === chosen);
  return models.length - shown.length > 1 ? shown : models;
}
