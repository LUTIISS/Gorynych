import type { Account, Chat, HadMind, Level, Member, Mind, Model, Provider } from "@/api/types";

/**
 * Which model works, and how hard it thinks. For the person that is one decision. What was chosen for one member counts first, then what they
 * usually want (the setting `minds`), then what the program does by itself. The core tells the programs by the same rule
 * (crates/core/src/mind.rs), so the page can say beforehand what will work.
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

/** `works`: what a conversation goes on with to which nobody has ever said anything. */
export function thinks({ provider, models, usual: programs }: Program, own: Mind, usual: Mind = NOTHING, works?: Mind): Thinks {
  const known = (id: string | undefined) => (id === undefined ? undefined : modelOf(models, id));
  // The usual one may be one that this subscription does not have. What was chosen here stays, also when it has left the list.
  const usually = named(usual.model);
  const chosen = named(own.model) ?? (models.length === 0 || known(usually) ? usually : undefined);
  const id = chosen ?? works?.model ?? programs;
  const found = known(id);
  const wanted = own.effort ?? (chosen ? found?.level : undefined) ?? usual.effort;
  // Codex and Antigravity keep the effort with the conversation. Claude Code looks into its settings each time.
  const kept = chosen === undefined && provider !== "claude" ? works?.effort : undefined;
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

/** After a press. What is the same as usual is no choice of its own: it goes along when the usual one changes. */
export function choose(own: Mind, usual: Mind, press: Mind): Mind {
  const next = { ...own, ...press };
  return clean({
    model: next.model === usual.model ? undefined : next.model,
    effort: next.effort === usual.effort ? undefined : next.effort,
  });
}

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

/** The model of a conversation that goes on with another one than its program would take now, because nobody has ever said which. */
export function keptIn({ models, usual }: Program, keeps: Mind | undefined): string | undefined {
  const [kept, own] = [keeps?.model, usual].map((id) => (id === undefined ? undefined : modelOf(models, id)?.model.id));
  return kept !== own ? kept : undefined;
}

/** What is seen here becomes the usual one. What nobody has chosen the program goes on deciding by itself. `kept`: see `keptIn`. */
export const asUsual = (own: Mind, usual: Mind, kept?: string): Mind =>
  clean({ model: named(own.model) ?? usual.model ?? kept, effort: own.effort ?? usual.effort });

/** Whether this is another choice than the usual one. The same said once more is none. */
export const differs = (own: Mind, usual: Mind = NOTHING): boolean => hasOwn(choose(own, usual, NOTHING));

const chatsWith = (chats: Chat[], isMeant: (member: Member) => boolean): number =>
  chats.filter(({ deletedAt, members }) => deletedAt === undefined && members.some(isMeant)).length;

/** In how many chats somebody of these programs has something else than usual. `here` are those who are not counted. */
export const chatsWithOther = (chats: Chat[], providers: Provider[], minds: Minds, here: string[] = []): number =>
  chatsWith(chats, (member) => providers.includes(member.provider) && differs(member, minds[member.provider]) && !here.includes(member.id));

/** In how many chats those are who had it. */
export const chatsOf = (chats: Chat[], had: HadMind[]): number => chatsWith(chats, ({ id }) => had.some((one) => one.id === id));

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
