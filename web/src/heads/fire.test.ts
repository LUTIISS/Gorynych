import { describe, expect, it } from "vitest";
import type { Account } from "@/api/types";
import { spentWindow, standInFor } from "./fire";

const NOW = Date.parse("2026-12-24T14:39:00Z");
const at = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();
const window = (key: string, used: number, hours?: number) => ({ key, label: key, used, resetsAt: hours === undefined ? undefined : at(hours) });
const account = (id: string, limits: Account["limits"], more: Partial<Account> = {}) =>
  ({ id, provider: id.split("/")[0], name: id, status: "ready", limits, models: [], ...more }) as Account;

describe("when the fire has run out", () => {
  it("has run out at a hundred percent, as the page writes it, and not before", () => {
    expect(spentWindow({ limits: [window("five", 99.4, 1)] }, NOW)).toBeUndefined();
    expect(spentWindow({ limits: [window("five", 99.6, 1)] }, NOW)?.key).toBe("five");
  });
  it("lasts as long as the window that ends last", () => {
    expect(spentWindow({ limits: [window("five", 100, 1), window("week", 100, 60)] }, NOW)?.key).toBe("week");
  });
  it("is back when the window has started anew, also before the program has told the new number", () => {
    expect(spentWindow({ limits: [window("five", 100, -0.01)] }, NOW)).toBeUndefined();
  });
  it("is out as long as nobody knows the end", () => {
    expect(spentWindow({ limits: [window("five", 100)] }, NOW)?.key).toBe("five");
  });
});

describe("who goes on in its stead", () => {
  const spent = account("claude/own", [window("five", 100, 1)], { email: "me@example.com" });
  const work = account("claude/work", [window("five", 71, 1)]);
  const codex = account("codex/own", [window("five", 12, 1)]);

  it("is another subscription of the same program, even if somebody else has more room", () => {
    expect(standInFor(spent, [spent, codex, work], NOW)?.id).toBe("claude/work");
  });
  it("is somebody else when that one is nearly used up as well", () => {
    expect(standInFor(spent, [spent, codex, account("claude/work", [window("five", 93, 1)])], NOW)?.id).toBe("codex/own");
  });
  it("is nobody who shares its limits, cannot answer or has run out too", () => {
    const twin = account("claude/twin", [window("five", 3, 1)], { email: "Me@Example.com" });
    const away = account("codex/own", [window("five", 3, 1)], { status: "signed_out" });
    const empty = account("antigravity/own", [window("five", 100, 2)]);
    expect(standInFor(spent, [spent, twin, away, empty], NOW)).toBeUndefined();
  });
  it("may be one that does not tell its limits", () => {
    expect(standInFor(spent, [spent, account("antigravity/own", [])], NOW)?.id).toBe("antigravity/own");
  });
});
