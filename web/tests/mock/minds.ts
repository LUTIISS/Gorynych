import type { HadMind, Level, Member, Mind, Model, Provider, Works } from "../../src/api/types.ts";
import { asEver, hasOwn, isAnew, isElse, type Minds, NOTHING, thinks, usually, type Whose, worksWith } from "../../src/mind/mind.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";

const NAMES: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max", ultra: "Ultra" };

export const levelsOf = (...ids: string[]): Level[] => ids.map((id) => ({ id, name: NAMES[id] ?? id }));

const UP_TO_MAX = ["low", "medium", "high", "xhigh", "max"];
const WITHOUT_EXTRA = ["low", "medium", "high", "max"];

function model(id: string, name: string, hint: [string, string], levels: string[], usual?: string): Model {
  return { id, name, hint: word(...hint), levels: levels.length > 0 ? levelsOf(...levels) : undefined, usual };
}

const complex: [string, string] = ["Для сложных и обычных задач", "For complex work and everyday tasks"];
const simple: [string, string] = ["Для задач попроще", "Most efficient for simpler tasks"];
const fast: [string, string] = ["Самая быстрая", "Fastest for quick answers"];

/** As Claude Code 2.1.332 named them on 2026-12-27, but for the oldest ones. With the settings of the person who had `xhigh` in them for one of them. */
export const modelsOfClaude = (): Model[] => [
  model("opus", "Opus 5.5", complex, UP_TO_MAX, "xhigh"),
  { ...model("claude-opus-5-6", "Opus 5.6", complex, UP_TO_MAX, "medium") },
  model("fable", "Fable 5.2", ["Для самого трудного", "For your toughest challenges"], UP_TO_MAX, "high"),
  model("sonnet", "Sonnet 5.5", simple, UP_TO_MAX, "medium"),
  model("claude-sonnet-5-6", "Sonnet 5.6", simple, UP_TO_MAX, "medium"),
  model("haiku", "Haiku 5.5", fast, UP_TO_MAX, "medium"),
  model("claude-opus-4-6", "Opus 4.6", complex, WITHOUT_EXTRA, "high"),
  model("claude-sonnet-4-6", "Sonnet 4.6", simple, WITHOUT_EXTRA, "high"),
  model("claude-haiku-4-5", "Haiku 4.5", fast, []),
];

export const modelsOfCodex = (): Model[] => [
  model("gpt-6", "GPT-6 Codex", ["Для больших задач в коде", "For large tasks in code"], [...UP_TO_MAX, "ultra"], "medium"),
  model("gpt-6-luna", "GPT-6 Luna", ["Быстрая и лёгкая", "Fast and light"], ["low", "medium", "high"], "medium"),
];

export const modelsOfAntigravity = (): Model[] => [{ id: "gemini", name: "Gemini 4 Pro", levels: levelsOf("low", "medium", "high"), usual: "high" }];

const NONE = { model: undefined, effort: undefined };

/**
 * What the programs would work with. It goes by the rule of the page, so it cannot find a mistake in it: whether the real core and the programs
 * do the same is asked in crates/core/tests/minds.rs.
 */
export class PretendedMinds {
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  private programOf({ accountId, provider }: Member) {
    return this.core.state.accounts.find(({ id }) => id === accountId) ?? { provider, models: [] };
  }

  private whoseOf(member: Member): Whose {
    const usual = (this.core.state.settings.minds as Minds | undefined)?.[member.provider] ?? NOTHING;
    return { program: this.programOf(member), own: { model: member.model, effort: member.effort }, usual, keeps: member.keeps };
  }

  /** By the names of the program. */
  of(member: Member): Mind {
    const { program, own, usual, keeps } = this.whoseOf(member);
    const { model, level } = thinks(program, own, usual, keeps);
    return { model: model?.id, effort: level?.id };
  }

  /** What stands at an answer that is over. */
  words(member: Member): Works | undefined {
    const { name, level } = worksWith(this.programOf(member), member.works ?? NOTHING);
    return name === undefined ? undefined : { model: name, ...(level && { effort: level.name }) };
  }

  /** Whoever is at work goes on with what it has. */
  isLater(member: Member): boolean {
    if (member.state === "idle" || !member.works) return false;
    const next = this.of(member);
    return next.model !== member.works.model || next.effort !== member.works.effort;
  }

  /** Until a model is usual, nobody misses it in an old conversation. */
  private othersOf(provider: Provider) {
    const theirs = this.core.state.chats.flatMap(({ members }) => members).filter((member) => member.provider === provider);
    const whose = theirs.map((member) => ({ member, whose: this.whoseOf(member) }));
    return whose.filter(({ whose }) => isElse(whose) && (hasOwn(whose.own) || whose.usual.model !== undefined));
  }

  others(provider: Provider): HadMind[] {
    return this.othersOf(provider).map(({ member, whose }) => {
      const [now, usual] = [thinks(whose.program, whose.own, whose.usual, whose.keeps), usually(whose)];
      const isAnother = now.model?.id !== usual.model?.id;
      const model = isAnother ? now.model?.id : member.model;
      return { id: member.id, ...(model && { model }), ...(member.effort && { effort: member.effort }), ...(isAnother && isAnew(whose, usual) && { anew: true }) };
    });
  }

  everywhere(provider: Provider): HadMind[] {
    const had = this.others(provider);
    for (const { member, whose } of this.othersOf(provider)) this.core.setMember(member.id, { ...NONE, ...asEver(whose) });
    return had;
  }

  back(had: HadMind[]) {
    for (const { id, model, effort } of had) this.core.setMember(id, { model, effort });
  }
}
