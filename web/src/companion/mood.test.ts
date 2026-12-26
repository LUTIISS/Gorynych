import { describe, expect, it } from "vitest";
import type { Account, Chat, ChatEvent, Member } from "@/api/types";
import { HARD, moodOf, readCompanion, wasHard } from "./mood";

const at = (hour: number) => new Date(2026, 11, 24, hour, 30).getTime();
const member = (state: Member["state"], more: Partial<Member> = {}) => ({ id: state, accountId: "claude/own", state, queued: 0, ...more }) as Member;
const chat = (...members: Member[]) => ({ id: "c", members, outcome: "done" }) as unknown as Chat;
const spent = { id: "claude/own", limits: [{ key: "five", label: "5 часов", used: 100 }] } as unknown as Account;
const mood = (chat: Chat, more: Partial<Parameters<typeof moodOf>[0]> = {}) => moodOf({ chat, accounts: [], isTyping: false, now: at(15), ...more });

describe("what the companion does", () => {
  it("brings a letter as long as somebody waits for the person, whatever else goes on", () => {
    expect(mood(chat(member("working"), member("waiting")), { isTyping: true, accounts: [spent], now: at(2) })).toBe("needed");
  });
  it("sits down while the person types, also while the others work", () => {
    expect(mood(chat(member("working")), { isTyping: true })).toBe("sits");
  });
  it("works while they work, day and night", () => {
    expect(mood(chat(member("working")), { now: at(2) })).toBe("works");
  });
  it("is out of fire when somebody of this chat is, and not for a subscription that is elsewhere", () => {
    expect(mood(chat(member("idle")), { accounts: [spent] })).toBe("spent");
    expect(mood(chat(member("idle", { accountId: "codex/own" })), { accounts: [spent] })).toBe("rests");
  });
  it("sleeps from eleven to six and is up the rest of the day", () => {
    expect([22, 23, 0, 5, 6, 15].map((hour) => mood(chat(member("idle")), { now: at(hour) }))).toEqual(["rests", "sleeps", "sleeps", "sleeps", "rests", "rests"]);
  });
});

describe("what is worth a salute", () => {
  const checked = [{ body: { kind: "relay", what: "check" } }] as unknown as ChatEvent[];
  it("is work that has taken its time, or that somebody has checked", () => {
    expect(wasHard(chat(member("idle")), HARD, [])).toBe(true);
    expect(wasHard(chat(member("idle")), 20_000, checked)).toBe(true);
    expect(wasHard(chat(member("idle")), 20_000, [])).toBe(false);
  });
  it("is nothing that has gone wrong", () => {
    expect(wasHard({ ...chat(member("idle")), outcome: "failed" }, HARD * 2, checked)).toBe(false);
  });
  it("is no work that has only stopped for a question", () => {
    expect(wasHard(chat(member("idle"), member("waiting")), HARD * 2, checked)).toBe(false);
  });
});

describe("who it is", () => {
  it("is nobody until somebody has been chosen, and nobody when an older page does not know the name", () => {
    expect(readCompanion(undefined)).toBe("none");
    expect(readCompanion("kolobok")).toBe("none");
    expect(readCompanion("ilya")).toBe("ilya");
  });
});
