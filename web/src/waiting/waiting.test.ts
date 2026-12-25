import { describe, expect, it } from "vitest";
import type { Chat, Member, Waiting } from "@/api/types";
import type { Outgoing } from "@/state/outbox";
import { asMessages, beforeWhich, hasToWait, inTheWay, moved, onTheWayToLine, reasonOf } from "./waiting";

const member = (id: string, more: Partial<Member> = {}): Member => ({
  id,
  chatId: "c",
  accountId: `claude/${id}`,
  provider: "claude",
  accountName: id,
  mode: "auto",
  state: "idle",
  queued: 0,
  ...more,
});
const busy = (id: string) => member(id, { state: "working" });

const chat = (members: Member[], more: Partial<Chat> = {}): Chat => ({
  id: "c",
  rev: 1,
  projectId: "p",
  title: "Чат",
  createdAt: "",
  updatedAt: "",
  archived: false,
  unread: false,
  members,
  ...more,
});

const waits = (id: string, to: string[], more: Partial<Waiting> = {}): Waiting => ({ id, text: id, to, at: "", ...more });

const sent = (key: string, to: string[], status: Outgoing["status"] = "sending"): Outgoing => ({
  key,
  chatId: "c",
  text: key,
  to,
  files: [],
  status,
  after: 0,
});

describe("where a message is seen before the Mac has answered", () => {
  it("goes at once when somebody it is for is free", () => {
    expect(hasToWait(chat([member("a")]), ["a"])).toBe(false);
    expect(hasToWait(chat([busy("a"), member("b")]), ["a", "b"])).toBe(false);
  });

  it("waits when all of them have something else to do", () => {
    expect(hasToWait(chat([busy("a"), member("b")]), ["a"])).toBe(true);
    expect(hasToWait(chat([member("a", { queued: 1 })]), ["a"]), "it begins in a moment").toBe(true);
    expect(hasToWait(chat([member("a", { state: "waiting" })]), ["a"]), "it has asked something").toBe(true);
  });

  it("does not go past an earlier one for the same member, and does go past one for somebody else", () => {
    const line = [waits("one", ["a"])];
    expect(hasToWait(chat([busy("a"), member("b")], { line }), ["a", "b"])).toBe(true);
    expect(hasToWait(chat([busy("a"), member("b")], { line }), ["b"])).toBe(false);
  });

  it("goes first into a line that stands still", () => {
    const line = [waits("one", ["a"])];
    expect(hasToWait(chat([member("a")], { line, held: { by: "failed", members: ["a"] } }), ["a"])).toBe(false);
  });

  it("waits for the end of a check, whoever it is for", () => {
    const check = { by: "b", rounds: 2 };
    expect(hasToWait(chat([member("a"), busy("b")], { check }), ["a"])).toBe(true);
    expect(hasToWait(chat([member("a"), member("b")], { check }), ["a"])).toBe(false);
    expect(hasToWait(chat([member("a"), busy("c")], { check }), ["a"]), "whoever checked has left").toBe(false);
  });

  it("knows that of two sent at once the second one has to wait, unless the first has not arrived", () => {
    const both = [sent("one", ["a"]), sent("two", ["a"])];
    expect(onTheWayToLine(chat([member("a")]), both).map(({ key }) => key)).toEqual(["two"]);
    expect(onTheWayToLine(chat([member("a"), member("b")]), [both[0]!, sent("two", ["b"])])).toEqual([]);
    expect(onTheWayToLine(chat([member("a")]), [sent("one", ["a"], "failed"), both[1]!])).toEqual([]);
  });

  it("leaves in the chat what takes the place of another message, or goes into another version", () => {
    for (const place of [{ instead: 3 }, { way: "w" }]) {
      const messages = [{ ...sent("one", ["a"]), ...place }, sent("two", ["a"])];
      expect(onTheWayToLine(chat([busy("a")]), messages).map(({ key }) => key)).toEqual(["two"]);
    }
  });

  it("leaves one that has not arrived where it stood, whoever begins or ends meanwhile", () => {
    const failed = sent("one", ["a"], "failed");
    expect(onTheWayToLine(chat([busy("a")]), [failed])).toEqual([]);
    expect(onTheWayToLine(chat([member("a")]), [{ ...failed, inLine: true }])).toHaveLength(1);
    // Sent once more, it goes where the others go.
    expect(onTheWayToLine(chat([member("a")]), [{ ...failed, inLine: true, status: "sending" }])).toEqual([]);
  });
});

describe("why the line waits", () => {
  const first = waits("one", ["a", "b"]);

  it("names whoever has to finish", () => {
    expect(reasonOf(chat([busy("a"), busy("b"), busy("c")]), first)).toEqual({ why: "work", members: ["a", "b"] });
  });

  it("says when it is the person they wait for, and only when nobody else could begin", () => {
    const asking = member("a", { state: "waiting" });
    expect(reasonOf(chat([asking]), waits("one", ["a"]))).toEqual({ why: "ask", members: ["a"] });
    expect(reasonOf(chat([asking, busy("b")]), first)).toEqual({ why: "work", members: ["a", "b"] });
  });

  it("speaks of the check, and of an ask in the middle of it", () => {
    const check = { by: "b", rounds: 2 };
    expect(reasonOf(chat([member("a"), busy("b")], { check }), waits("one", ["a"]))).toEqual({ why: "check" });
    const asking = member("b", { state: "waiting" });
    expect(reasonOf(chat([member("a"), asking], { check }), waits("one", ["a"]))).toEqual({ why: "ask", members: ["b"] });
  });

  it("tells a stop from a mistake and from a limit that has run out", () => {
    const held = { by: "stopped", members: ["a"] } as const;
    const at = (more: object) => reasonOf(chat([member("a")], { held: { ...held, members: ["a"], ...more } }), first);
    expect(at({})).toEqual({ why: "stopped", members: ["a"] });
    expect(at({ by: "failed" })).toEqual({ why: "failed", members: ["a"] });
    expect(at({ by: "failed", until: "2099" })).toEqual({ why: "limit", members: ["a"], until: "2099", goesOn: false });
  });

  it("says that it is read after this step when the program has it already", () => {
    expect(reasonOf(chat([busy("a")]), waits("one", ["a"], { now: "given" }))).toEqual({ why: "given", members: ["a"] });
    expect(reasonOf(chat([busy("a")]), waits("one", ["a"], { now: "refused" }))).toEqual({ why: "work", members: ["a"] });
  });

  it("says that somebody was told to stop, that it is being changed, or that it goes", () => {
    expect(reasonOf(chat([busy("a")]), waits("one", ["a"], { first: true }))).toEqual({ why: "stopping", members: ["a"] });
    expect(reasonOf(chat([busy("a")]), waits("one", ["a"], { editing: true }))).toEqual({ why: "work", members: ["a"] });
    expect(reasonOf(chat([member("a")]), waits("one", ["a"], { editing: true }))).toEqual({ why: "editing" });
    expect(reasonOf(chat([member("a")]), waits("one", ["a"]))).toEqual({ why: "nothing" });
  });

  it("knows who would have to be stopped for a message", () => {
    const ids = (chat: Chat, to: string[]) => inTheWay(chat, to).map(({ id }) => id);
    expect(ids(chat([busy("a"), busy("b"), member("c")]), ["a", "c"])).toEqual(["a"]);
    expect(ids(chat([busy("a"), member("b")], { check: { by: "b", rounds: 1 } }), ["b"])).toEqual(["a"]);
  });
});

describe("the order", () => {
  const line = ["one", "two", "three"].map((id) => ({ id }));

  it("changes for one, and the Mac hears before which one it stands", () => {
    const after = moved(line, "three", 0);
    expect(after.map(({ id }) => id)).toEqual(["three", "one", "two"]);
    expect(beforeWhich(after, "three")).toBe("one");
    expect(beforeWhich(moved(line, "one", 2), "one"), "at the end").toBe("");
    expect(moved(line, "nobody", 0)).toBe(line);
  });

  it("shows which ones go as one message", () => {
    const to = ["a"];
    const all = [waits("1", to), waits("2", to), waits("/compact", to), waits("3", to), waits("4", ["b"]), waits("5", ["b"])];
    expect(asMessages(all, true)).toEqual([0, 0, 1, 2, 3, 3]);
    expect(asMessages(all, false)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(asMessages([waits("1", to, { now: "given" }), waits("2", to), waits("3", to)], true)).toEqual([0, 1, 1]);
    const file = { id: "f", name: "a.png", size: 1, kind: "image/png" };
    const six = Array.from({ length: 6 }, () => file) as Waiting["files"];
    expect(asMessages([waits("1", to, { files: six }), waits("2", to, { files: six }), waits("3", to)], true)).toEqual([0, 1, 1]);
  });
});
