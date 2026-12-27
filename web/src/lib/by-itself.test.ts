import { describe, expect, it } from "vitest";
import type { Account } from "@/api/types";
import { whatTheyDo } from "./by-itself";

const account = (id: string, more: Partial<Account> = {}): Account => {
  const [provider, name] = id.split("/") as [Account["provider"], string];
  return { id, rev: 0, provider, name, own: name === "own", status: "ready", limits: [], models: [], ...more };
};

describe("the mode in which a program does as it is set up", () => {
  it("says what each of them does, and where that is written", () => {
    const all = [account("codex/own", { byItself: "works_inside" }), account("claude/work", { byItself: "asks_nothing" }), account("claude/own", { byItself: "asks_about_all" })];
    expect(whatTheyDo(all)).toBe(
      "Сейчас Codex работает в папке проекта без вопросов, а о сети и остальном спрашивает; Claude Code спрашивает о правках и командах. Так настроено в самих программах: ~/.codex/config.toml, ~/.claude/settings.json. Горыныч ничего не добавляет.",
    );
  });

  it("says nothing of a program that does not tell", () => {
    expect(whatTheyDo([account("antigravity/own"), account("claude/own", { status: "checking" })])).toBeUndefined();
  });
});
