import { beforeEach, describe, expect, it } from "vitest";
import type { ChatEvent } from "@/api/types";
import { data } from "./data";
import { leaveBeginning, leaveHistory } from "./history";
import { keepPlace } from "./places";
import { emptyData } from "./reduce";

const events = (count: number): ChatEvent[] =>
  Array.from({ length: count }, (_, place) => ({
    seq: place + 1,
    chatId: "c",
    at: "2026-12-25T10:00:00Z",
    body: { kind: "answer", text: `${place}` },
  }));

const held = () => {
  const { events, more } = data.get().history.c!;
  return { from: events[0]!.seq, to: events.at(-1)!.seq, more };
};

describe("a chat that somebody has left", () => {
  beforeEach(() => {
    keepPlace("c", undefined);
    data.set({ ...emptyData, history: { c: { events: events(700), more: false, loaded: true, status: "idle" } } });
  });

  it("keeps only its end, and knows that there is more", () => {
    leaveHistory("c");
    expect(held()).toEqual({ from: 601, to: 700, more: true });
  });

  it("keeps everything from the place on where somebody was reading, and a page before it", () => {
    keepPlace("c", { seq: 250, top: 12, height: 80, last: 700 });
    leaveHistory("c");
    expect(held()).toEqual({ from: 150, to: 700, more: true });
  });

  it("is left as it is when that place is near its beginning", () => {
    keepPlace("c", { seq: 40, top: 12, height: 80, last: 700 });
    leaveHistory("c");
    expect(held()).toEqual({ from: 1, to: 700, more: false });
  });
});

/** A message, an action, an answer and the end of it, again and again. */
const rounds = (count: number): ChatEvent[] =>
  events(count * 4).map((event, place) => (place % 4 === 0 ? { ...event, body: { kind: "user", text: `${place}`, to: ["m"] } } : event));

describe("a chat that stays open while agents write", () => {
  const open = (all: ChatEvent[]) =>
    data.set({ ...emptyData, history: { c: { events: all, more: false, loaded: true, status: "idle" } } });

  it("lets go of its beginning once it has grown long, and begins with a message then", () => {
    open(rounds(126));
    leaveBeginning("c");
    expect(held()).toEqual({ from: 305, to: 504, more: true });
    expect(data.get().history.c!.events[0]!.body.kind).toBe("user");
  });

  it("is left alone until then", () => {
    open(rounds(125));
    leaveBeginning("c");
    expect(held()).toEqual({ from: 1, to: 500, more: false });
  });

  it("keeps what somebody still works at, or waits for an answer to", () => {
    open(rounds(200));
    leaveBeginning("c", 102);
    expect(held()).toEqual({ from: 101, to: 800, more: true });
  });

  it("keeps the whole of one long answer with the message to it", () => {
    open([rounds(1)[0]!, ...events(900).slice(1)]);
    leaveBeginning("c");
    expect(held()).toEqual({ from: 1, to: 900, more: false });
  });

  it("waits while older ones are on their way", () => {
    open(rounds(200));
    data.set({ ...data.get(), history: { c: { ...data.get().history.c!, status: "loading" } } });
    leaveBeginning("c");
    expect(held()).toEqual({ from: 1, to: 800, more: false });
  });
});
