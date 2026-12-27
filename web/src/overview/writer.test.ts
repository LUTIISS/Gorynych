import { describe, expect, it } from "vitest";
import type { Account, Provider } from "@/api/types";
import { readChosen, usualWriter, writerName, writerOf } from "./writer";

const account = (provider: Provider, name: string, models: string[], more: Partial<Account> = {}): Account => ({
  id: `${provider}/${name}`,
  rev: 1,
  provider,
  name,
  own: name === "own",
  status: "ready",
  limits: [],
  models: models.map((id) => ({ id, name: id.toUpperCase() })),
  ...more,
});
const nameOf = (accounts: Account[], chosen?: unknown) => {
  const writer = writerOf(accounts, readChosen(chosen));
  return writer && `${writer.account.id}: ${writerName(writer)}`;
};

const claude = account("claude", "own", ["opus", "haiku"]);
const codex = account("codex", "own", ["gpt-5.5", "gpt-5.5-mini"]);
const gemini = account("antigravity", "own", ["gemini-3-flash-low"]);

describe("who writes the overview", () => {
  it("is the lightest model of the first program that is signed in, as in the core", () => {
    expect(nameOf([codex, gemini, claude])).toBe("claude/own: Claude HAIKU");
    expect(nameOf([codex, gemini])).toBe("antigravity/own: Antigravity GEMINI-3-FLASH-LOW");
    expect(nameOf([codex])).toBe("codex/own: Codex GPT-5.5-MINI");
    expect(nameOf([account("codex", "own", ["gpt-6", "gpt-6-luna"])])).toBe("codex/own: Codex GPT-6-LUNA");
    const levels = ["low", "high"].map((id) => ({ id, name: id }));
    const google = account("antigravity", "own", [], { models: [{ id: "pro", name: "Pro" }, { id: "neon", name: "Neon", levels }] });
    expect(nameOf([google])).toBe("antigravity/own: Antigravity Neon");
    // Chosen before levels were one model with a scale.
    expect(nameOf([google], { account: "antigravity/own", model: "neon-high" })).toBe("antigravity/own: Antigravity Neon");
  });

  it("is the login of this Mac rather than one that was added", () => {
    expect(nameOf([account("claude", "Работа", ["haiku"]), claude])).toBe("claude/own: Claude HAIKU");
    const out = { ...claude, status: "signed_out" as const };
    expect(nameOf([out, account("claude", "Работа", ["haiku"])])).toBe("claude/Работа: Claude HAIKU");
  });

  it("is whom the person has chosen, as long as they are signed in", () => {
    expect(nameOf([claude, codex], { account: "codex/own", model: "gpt-5.5" })).toBe("codex/own: Codex GPT-5.5");
    const out = { ...codex, status: "signed_out" as const };
    expect(nameOf([claude, out], { account: "codex/own", model: "gpt-5.5" })).toBe("claude/own: Claude HAIKU");
    expect(nameOf([claude], "codex")).toBe("claude/own: Claude HAIKU");
  });

  it("is nobody when nobody is signed in", () => {
    expect(usualWriter([{ ...claude, status: "signed_out" }])).toBeUndefined();
    expect(nameOf([])).toBeUndefined();
  });

  it("is called by the program alone when its models are not known yet", () => {
    expect(nameOf([account("claude", "own", [])])).toBe("claude/own: Claude");
  });
});
