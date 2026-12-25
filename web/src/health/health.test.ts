import { describe, expect, it } from "vitest";
import type { Account, Chat, Health, Running } from "@/api/types";
import { busy, resting, wantsOf } from "./health";

const NOW = Date.parse("2026-12-24T20:00:00Z");
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const MB = 1_000_000;

const running = (memberId: string, more: Partial<Running> = {}): Running => ({
  memberId,
  chatId: "c",
  since: at(-30),
  memory: 300 * MB,
  ...more,
});
const health = (programs: Running[], more: Partial<Health> = {}): Health => ({ since: at(-250), programs, parts: [], isTight: false, ...more });
const account = (id: string, status: Account["status"]) => ({ id, provider: "claude", name: id, own: true, status }) as Account;
const chats = [{ id: "c", members: [{ id: "a", accountId: "x" }] }] as Chat[];

describe("what wants a hand", () => {
  it("is nothing while agents work and rest as they should", () => {
    const programs = [running("a", { processor: 40 }), running("b", { restsUntil: at(4) })];
    expect(wantsOf({ health: health(programs), accounts: [account("x", "ready"), account("unused", "signed_out")], chats, outside: { step: "open", address: "https://x" } })).toEqual([]);
  });

  it("is said with the most urgent first", () => {
    const programs = [running("a", { silentSince: at(-14) }), running("b", { restsUntil: at(4) }), running("c", { restsUntil: at(9) })];
    const wants = wantsOf({
      health: health(programs, { isTight: true }),
      room: { left: 1_400 * MB, waiting: 0 },
      accounts: [account("x", "signed_out")],
      chats,
      outside: { step: "broken", problem: "?" },
    });
    expect(wants.map(({ kind }) => kind)).toEqual(["room", "memory", "silent", "address", "account"]);
    expect(wants[1]).toMatchObject({ resting: 2, size: 600 * MB });
  });

  it("says when the chats were not copied, and why", () => {
    const copies = { data: "", folder: "", isUsual: true, list: [], files: 0, problem: "На диске нет места" };
    expect(wantsOf({ health: health([]), accounts: [], chats, copies })).toEqual([{ kind: "copies", problem: "На диске нет места" }]);
    expect(wantsOf({ health: health([]), accounts: [], chats, copies: { ...copies, problem: undefined } })).toEqual([]);
  });

  it("asks once whether the app opens with the Mac, when something waits for it there", () => {
    expect(wantsOf({ health: health([]), accounts: [], chats, staysClosed: true })).toEqual([{ kind: "login" }]);
  });

  it("does not complain about memory when there is nothing of ours to let go", () => {
    expect(wantsOf({ health: health([running("a")], { isTight: true }), accounts: [], chats })).toEqual([]);
  });
});

describe("programs", () => {
  it("rest until the last of them is closed", () => {
    const programs = [running("a"), running("b", { restsUntil: at(9) }), running("c", { restsUntil: at(4) })];
    expect(busy(programs).map(({ memberId }) => memberId)).toEqual(["a"]);
    expect(resting(programs)).toMatchObject({ size: 600 * MB, until: at(9) });
    expect(resting([]).until).toBeUndefined();
  });
});

it("what every page hears by itself is enough to say that something is wrong, and nobody is asked for more", () => {
  const unasked = health([]);
  expect(wantsOf({ health: unasked, accounts: [], chats })).toEqual([]);
  expect(wantsOf({ health: unasked, accounts: [], chats, room: { left: 0, waiting: 2 } }).map(({ kind }) => kind)).toEqual(["room"]);
});
