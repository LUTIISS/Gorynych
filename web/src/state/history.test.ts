import { beforeEach, describe, expect, it } from "vitest";
import type { ChatEvent } from "@/api/types";
import { data } from "./data";
import { leaveHistory } from "./history";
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
