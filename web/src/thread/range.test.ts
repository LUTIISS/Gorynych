import { describe, expect, it } from "vitest";
import type { ChatEvent, EventBody } from "@/api/types";
import { EVERYTHING, isIn, pieceWith, rangeAround, rangeOfEnd, startOf, widen } from "./range";
import { answersToAsks, buildThread } from "./rounds";

/** Rounds of four events: a message, two actions and an answer. The first begins with event 1, the second with 5. */
function chat(rounds: number) {
  const events: ChatEvent[] = [];
  const add = (body: EventBody, memberId?: string) =>
    events.push({ seq: events.length + 1, chatId: "c", memberId, at: "2026-12-23T10:00:00Z", body });
  for (let round = 0; round < rounds; round += 1) {
    add({ kind: "user", text: `Вопрос ${round}`, to: ["a"] });
    add({ kind: "tool", id: `t${round}`, name: "Чтение", title: "a.ts", failed: false }, "a");
    add({ kind: "tool", id: `u${round}`, name: "Чтение", title: "b.ts", failed: false }, "a");
    add({ kind: "answer", text: "Готово" }, "a");
    add({ kind: "turn", status: "done" }, "a");
  }
  return { events, parts: buildThread(events).parts };
}

const { parts } = chat(20);
/** Numbers of the rounds that are drawn. */
const drawn = (range: Parameters<typeof isIn>[1], all = parts) =>
  all.flatMap((part, place) => (isIn(part, range) ? [place] : []));

describe("drawing a part of a long chat", () => {
  it("takes the round of the found event and some on both sides", () => {
    // Event 54 is the answer of the round that begins with event 51.
    expect(startOf(parts[10]!)).toBe(51);
    expect(drawn(rangeAround(parts, 54, 10))).toEqual([8, 9, 10, 11, 12]);
  });

  it("is open at the edges, so that what is added there is drawn", () => {
    expect(rangeAround(parts, 2, 10)).toEqual({ from: EVERYTHING.from, to: startOf(parts[2]!) });
    expect(rangeAround(parts, 99, 10)).toEqual({ from: startOf(parts[17]!), to: EVERYTHING.to });
    expect(drawn(rangeOfEnd(parts, 10))).toEqual([18, 19]);
    expect(rangeOfEnd(parts, 10).to).toBe(EVERYTHING.to);
  });

  it("has no open edge under a passage from far up, because what comes next is not there", () => {
    const at = rangeAround(parts, 99, 10, false);
    expect(at).toEqual({ from: startOf(parts[17]!), to: startOf(parts[19]!) });
    expect(widen(parts, at, "to", 10, false).to).toBe(startOf(parts[19]!));
    // The next pages have come, and the last of them is the end of the chat.
    expect(drawn(widen(chat(24).parts, at, "to", 10), chat(24).parts)).toEqual([17, 18, 19, 20, 21]);
    expect(widen(chat(20).parts, at, "to", 10).to).toBe(EVERYTHING.to);
  });

  it("grows on one side until it meets the edge", () => {
    const middle = rangeAround(parts, 54, 5);
    expect(drawn(middle)).toEqual([9, 10, 11]);
    expect(drawn(widen(parts, middle, "from", 10))).toEqual([7, 8, 9, 10, 11]);
    expect(drawn(widen(parts, middle, "to", 10))).toEqual([9, 10, 11, 12, 13]);
    expect(widen(parts, middle, "to", 1000).to).toBe(EVERYTHING.to);
    expect(widen(parts, middle, "from", 1000).from).toBe(EVERYTHING.from);
  });

  it("holds together when older events are loaded above", () => {
    const { events, parts: all } = chat(20);
    const loaded = buildThread(events.slice(40)).parts;
    const range = rangeAround(loaded, 54, 5);
    expect(drawn(range, all)).toEqual([9, 10, 11]);
  });

  it("copes with a chat that is empty or has only one round", () => {
    expect(rangeAround([], 5, 10)).toEqual(EVERYTHING);
    expect(rangeOfEnd([], 10)).toEqual(EVERYTHING);
    expect(rangeAround(chat(1).parts, 3, 10)).toEqual(EVERYTHING);
  });
});

describe("finding the piece with an event", () => {
  const find = (seq: number, events = chat(3).events) => pieceWith(buildThread(events).parts, seq, answersToAsks(events));

  it("knows messages, answers and actions that are folded into one line", () => {
    expect(find(6)).toBe("round-6");
    expect(find(9)).toBe("event-9");
    expect(find(7)).toBe("actions-7");
    expect(find(8)).toBe("actions-7");
  });

  it("goes to the message of the round when the event itself is not shown", () => {
    expect(find(10)).toBe("round-6");
    expect(find(999)).toBe("round-11");
    expect(pieceWith([], 5, new Map())).toBeUndefined();
  });
});
