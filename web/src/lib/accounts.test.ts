import { describe, expect, it } from "vitest";
import type { Account } from "@/api/types";
import { byRoom, freestIds, twinOf } from "./accounts";

const account = (id: string, used: number[] | undefined, more: Partial<Account> = {}): Account => ({
  id,
  rev: 1,
  provider: id.split("/")[0] as Account["provider"],
  name: id,
  own: false,
  status: "ready",
  limits: (used ?? []).map((value, place) => ({ key: String(place), label: "5 часов", used: value })),
  models: [],
  ...more,
});

describe("choosing a subscription", () => {
  const accounts = [
    account("claude/full", [93, 81]),
    account("codex/out", undefined, { status: "signed_out" }),
    account("claude/half", [10, 50]),
    account("codex/silent", undefined),
    account("codex/free", [5, 12]),
    account("claude/checked", [1], { status: "checking" }),
  ];

  it("shows the one with the most room first, and those that cannot answer last", () => {
    expect(byRoom(accounts).map(({ id }) => id)).toEqual([
      "codex/free",
      "claude/half",
      "claude/full",
      "codex/silent",
      "claude/checked",
      "codex/out",
    ]);
  });

  it("names the freest where there is a choice between accounts of one program", () => {
    expect([...freestIds(accounts)].toSorted()).toEqual(["claude/half", "codex/free"]);
    expect([...freestIds([account("claude/a", [50]), account("codex/b", [1])])]).toEqual([]);
  });

  it("names nobody when it does not know, or when they are equal", () => {
    expect([...freestIds([account("claude/a", undefined), account("claude/b", undefined)])]).toEqual([]);
    expect([...freestIds([account("claude/a", [50]), account("claude/b", [50])])]).toEqual([]);
  });
});

describe("two subscriptions signed in to one account", () => {
  const own = account("claude/own", [1], { email: "Me@example.com" });
  const work = account("claude/work", [1], { email: "me@example.com" });

  it("are recognised by the email", () => {
    expect(twinOf(work, [own, work])?.id).toBe("claude/own");
    expect(twinOf(own, [own, work])?.id).toBe("claude/work");
  });

  it("are not found among other programs, without an email, or among those that are signed out", () => {
    expect(twinOf(work, [work, account("codex/own", [1], { email: "me@example.com" })])).toBeUndefined();
    expect(twinOf(account("claude/x", [1]), [account("claude/y", [1])])).toBeUndefined();
    expect(twinOf(work, [work, { ...own, status: "signed_out" }])).toBeUndefined();
  });
});
