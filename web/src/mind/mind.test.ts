import { describe, expect, it } from "vitest";
import type { Chat, Level, Mind, Model, Provider } from "@/api/types";
import { asEver, asUsual, chatsOf, choose, differs, firstOf, hasOwn, isAnew, isElse, mostOf, pressOf, type Program, thinks, type Whose, wordsOf, worksWith } from "./mind";

const NAMES: Record<string, string> = { xhigh: "Extra high" };
const level = (id: string): Level => ({ id, name: NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1) });
const model = (id: string, name: string, levels: string[], usual?: string, full?: string): Model => ({ id, name, levels: levels.map(level), usual, full });

const ALL = ["low", "medium", "high", "xhigh", "max"];
const claude: Program = {
  provider: "claude",
  usual: "opus",
  models: [
    model("opus", "Opus 5.6", ALL, "xhigh", "claude-opus-5-6"),
    model("older", "Opus 4.6", ["low", "medium", "high", "max"], "high"),
    model("haiku", "Haiku 4.5", []),
  ],
};
const codex: Program = { provider: "codex", usual: "gpt-6", models: [model("gpt-6", "GPT-6", ALL, "medium"), model("gpt-5", "GPT-5", ["low", "medium", "high", "xhigh"], "medium")] };

const says = (program: Program, own: Mind, usual?: Mind, works?: Mind) => wordsOf(thinks(program, own, usual, works));

describe("what will work", () => {
  it("is as the program is set up until somebody chooses, and is called by its name", () => {
    expect(says(claude, {})).toBe("Opus 5.6 · Extra high");
    expect(says(claude, { model: "default" })).toBe("Opus 5.6 · Extra high");
    expect(says(claude, { model: "older" })).toBe("Opus 4.6 · High");
    expect(says(claude, { model: "haiku" })).toBe("Haiku 4.5");
  });

  it("is what was chosen for this one, then what is usual, each part by itself", () => {
    const usual = { model: "older", effort: "max" };
    expect(says(claude, {}, usual)).toBe("Opus 4.6 · Max");
    expect(says(claude, { effort: "low" }, usual)).toBe("Opus 4.6 · Low");
    expect(says(claude, { model: "opus" }, usual)).toBe("Opus 5.6 · Max");
    expect(says(claude, { model: "claude-opus-5-6" }, usual)).toBe("Opus 5.6 · Max");
  });

  it("is the next level below when the model does not have the one that is wanted, and that can be said", () => {
    expect(says(claude, { model: "older", effort: "xhigh" })).toBe("Opus 4.6 · High");
    const { level: got, lacks } = thinks(codex, { model: "gpt-5" }, { effort: "max" });
    expect([got?.name, lacks?.name]).toEqual(["Extra high", "Max"]);
    expect(thinks(claude, { model: "haiku", effort: "max" })).toMatchObject({ name: "Haiku 4.5", level: undefined, lacks: undefined });
  });

  it("is no usual model that this subscription does not have, but a chosen one that has left the list stays", () => {
    expect(says(claude, {}, { model: "gone", effort: "max" })).toBe("Opus 5.6 · Max");
    expect(says(claude, { model: "gone" }, { effort: "max" })).toBe("gone · Max");
  });

  it("is the model that a conversation has whatever becomes usual, and the usual effort", () => {
    const usual = { model: "opus", effort: "low" };
    expect(says(claude, {}, usual, { model: "claude-opus-4-6-of-its-program" })).toBe("claude-opus-4-6-of-its-program · Low");
    expect(says(claude, {}, usual, { model: "older" })).toBe("Opus 4.6 · Low");
    expect(says(claude, { model: "opus" }, {}, { model: "older" })).toBe("Opus 5.6 · Extra high");
  });

  it("is what the conversation has worked with when nobody has ever said anything to it", () => {
    expect(says(claude, {}, {}, { model: "older", effort: "max" })).toBe("Opus 4.6 · High");
    expect(says(codex, {}, {}, { model: "gpt-5", effort: "low" })).toBe("GPT-5 · Low");
    expect(says(codex, {}, { effort: "high" }, { model: "gpt-5", effort: "low" })).toBe("GPT-5 · High");
    expect(says(codex, { model: "gpt-6" }, {}, { model: "gpt-5", effort: "low" })).toBe("GPT-6 · Medium");
  });

  it("can be said before the program has named its models", () => {
    const silent: Program = { provider: "claude", models: [] };
    expect(says(silent, {})).toBe("");
    expect(says(silent, { model: "opus" }, { effort: "xhigh" })).toBe("opus · Extra high");
  });

  it("is one model with a level where each level was a model of its own", () => {
    const google: Program = { provider: "antigravity" as Provider, models: [model("gemini-4", "Gemini 4", ["low", "high"], "high")] };
    expect(says(google, { model: "gemini-4-low" }, { effort: "high" })).toBe("Gemini 4 · Low");
    // As the update has made it usual, and then the person has said how hard it is to think.
    expect(says(google, {}, { model: "gemini-4-low", effort: "high" })).toBe("Gemini 4 · High");
  });
});

it("says what really works in words, also when no list explains it", () => {
  expect(wordsOf(worksWith(claude, { model: "claude-opus-5-6", effort: "max" }))).toBe("Opus 5.6 · Max");
  expect(wordsOf(worksWith(claude, { model: "claude-new", effort: "xhigh" }))).toBe("claude-new · Extra high");
});

describe("a press", () => {
  const whose = (own: Mind, usual: Mind = {}, keeps?: Mind): Whose => ({ program: claude, own, usual, keeps });
  const seen = (one: Whose) => thinks(one.program, one.own, one.usual, one.keeps);

  it("that chooses the usual one leaves nothing of its own", () => {
    const usual = { model: "opus", effort: "max" };
    expect(choose(whose({}, usual), { effort: "low" })).toEqual({ effort: "low" });
    expect(choose(whose({ effort: "low" }, usual), { effort: "max" })).toEqual({});
    expect(choose(whose({ effort: "low" }, usual), { model: "older" })).toEqual({ model: "older", effort: "low" });
    expect(hasOwn(choose(whose({}), { effort: "medium" }))).toBe(true);
  });

  it("names the model in a conversation, which keeps its own otherwise", () => {
    const usual = { model: "opus", effort: "max" };
    const old = whose({}, usual, { model: "older" });
    expect(choose(old, { model: "opus" })).toEqual({ model: "opus" });
    expect(choose({ ...old, own: { model: "opus" } }, { model: "older" })).toEqual({});
    expect([isElse(old), differs(old), asEver(old)]).toEqual([true, false, { model: "opus" }]);
    // Chosen there, and there is no answer from it yet. "As usual" is what the conversation has anyway.
    expect(asEver(whose({ model: "haiku" }, usual, { model: "claude-opus-5-6" }))).toEqual({});
    expect(isElse(whose({ model: "opus" }, usual, { model: "older" }))).toBe(false);
    expect(isElse(whose({ effort: "max" }, usual, { model: "opus" }))).toBe(false);
    // "As usual" has named what the program takes by itself, because nobody has said yet what is usual.
    expect(isElse(whose({ model: "opus" }, {}, { model: "older" }))).toBe(false);
  });

  it("has its price where another model is to read a conversation that has begun", () => {
    const old = whose({ model: "haiku" }, {}, { model: "claude-opus-5-6" });
    expect(isAnew(old, seen(old))).toBe(true);
    for (const own of [{}, { model: "opus" }, { effort: "max" }]) expect(isAnew({ ...old, own }, seen({ ...old, own }))).toBe(false);
    expect(isAnew(whose({ model: "haiku" }), seen(whose({ model: "haiku" })))).toBe(false);
  });

  it("makes usual what is seen, and leaves the rest to the program", () => {
    const make = (one: Whose) => asUsual(one, seen(one));
    expect(make(whose({ effort: "max" }))).toEqual({ effort: "max" });
    expect(make(whose({ effort: "max" }, {}, { model: "claude-opus-5-6" }))).toEqual({ effort: "max" });
    expect(make(whose({ effort: "max" }, {}, { model: "older" }))).toEqual({ model: "older", effort: "max" });
    expect(make(whose({ effort: "max" }, {}, { model: "gone" }))).toEqual({ effort: "max" });
    expect(make(whose({ model: "older" }, { model: "opus", effort: "max" }))).toEqual({ model: "older", effort: "max" });
    // Codex keeps the effort of a conversation from a terminal, and that is seen as well.
    expect(make({ program: codex, own: {}, usual: {}, keeps: { model: "gpt-5", effort: "high" } })).toEqual({ model: "gpt-5", effort: "high" });
  });
});

it("shows the first models and the chosen one, and never hides a single one", () => {
  const many = (count: number) => Array.from({ length: count }, (_, place) => model(`m${place}`, `M${place}`, []));
  const ids = (models: Model[]) => models.map(({ id }) => id).join(" ");
  expect(ids(firstOf(many(7), undefined))).toBe("m0 m1 m2 m3 m4 m5 m6");
  expect(ids(firstOf(many(15), "m9"))).toBe("m0 m1 m2 m3 m4 m5 m9");
});

it("understands what is written behind a command, however it is written", () => {
  const press = (what: "model" | "effort", words: string) => pressOf(what, words, claude, thinks(claude, {}));
  expect(press("effort", " max")).toEqual({ effort: "max" });
  expect(["xhigh", "Extra high", "x-high"].map((words) => press("effort", words))).toEqual([{ effort: "xhigh" }, { effort: "xhigh" }, { effort: "xhigh" }]);
  expect(press("model", "opus 4.6")).toEqual({ model: "older" });
  expect(press("model", "claude-opus-5-6")).toEqual({ model: "opus" });
  expect(press("model", "haiku")).toEqual({ model: "haiku" });
  expect([press("effort", ""), press("effort", "ultra"), press("model", "gpt")]).toEqual([undefined, undefined, undefined]);
});

it("offers the most to whoever thinks less, and nothing to whoever does so already", () => {
  expect(mostOf(thinks(claude, {}))?.name).toBe("Max");
  expect(mostOf(thinks(claude, { effort: "max" }))).toBeUndefined();
  const ultra: Program = { provider: "codex", usual: "gpt", models: [model("gpt", "GPT", [...ALL, "ultra"], "medium")] };
  expect(mostOf(thinks(ultra, {}))?.name).toBe("Max");
  expect(mostOf(thinks(ultra, { effort: "ultra" }))).toBeUndefined();
});

it("counts the chats of those who do something else, and none twice or from the trash", () => {
  const chat = (id: string, ...members: string[]) => ({ id, members: members.map((id) => ({ id })) }) as Chat;
  const chats = [chat("two", "a", "b"), chat("one", "c"), chat("other", "d"), { ...chat("thrown", "e"), deletedAt: "2026-12-27" }];
  expect(chatsOf(chats, ["a", "b", "c", "e", "gone"].map((id) => ({ id })))).toBe(2);
});
