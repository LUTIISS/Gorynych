import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Chat, ChatEvent } from "@/api/types";
import { data } from "./data";
import { comeTo, goFar, leaveBeginning, leaveFar, leaveHistory, loadLater, loadOlder, reaches, readAnew } from "./history";
import { keepPlace } from "./places";
import { applyPush, emptyData } from "./reduce";

const events = (count: number): ChatEvent[] =>
  Array.from({ length: count }, (_, place) => ({
    seq: place + 1,
    chatId: "c",
    at: "2026-12-25T10:00:00Z",
    body: { kind: "answer", text: `${place}` },
  }));

const open = (all: ChatEvent[], more: { more?: boolean } = {}) =>
  data.set({ ...data.get(), history: { c: { events: all, more: false, loaded: true, status: "idle", ...more } } });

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

  it("keeps only its end when that place is further up than the page has loaded: one goes there with one request", () => {
    open(events(1200).slice(500), { more: true });
    keepPlace("c", { seq: 40, top: 12, height: 80, last: 1200 });
    leaveHistory("c");
    expect(held()).toEqual({ from: 1101, to: 1200, more: true });
  });

  it("gathers only so much of what agents write there meanwhile, and all of it once somebody looks again", () => {
    const say = (seq: number) => data.set(applyPush(data.get(), { type: "event", event: { ...events(1)[0]!, seq } }).data);
    leaveHistory("c");
    let most = 0;
    for (let seq = 701; seq <= 2700; seq += 1) {
      say(seq);
      most = Math.max(most, data.get().history.c!.events.length);
    }
    expect(most).toBeLessThanOrEqual(500);
    expect(held()).toMatchObject({ to: 2700, more: true });
    comeTo("c");
    const { from } = held();
    for (let seq = 2701; seq <= 3700; seq += 1) say(seq);
    expect(held()).toEqual({ from, to: 3700, more: true });
  });

  it("is forgotten when it has become another one meanwhile, and is read when somebody opens it", () => {
    data.set({ ...data.get(), chats: [{ id: "c", turned: 1 } as Chat] });
    const [event] = events(1);
    expect(applyPush(data.get(), { type: "event", event: { ...event!, seq: 701 } }).data.history.c!.late).toHaveLength(1);
    leaveHistory("c");
    expect(applyPush(data.get(), { type: "event", event: { ...event!, seq: 701 } }).data.history).toEqual({});
  });

  it("is left as it is when that place is near its beginning", () => {
    keepPlace("c", { seq: 40, top: 12, height: 80, last: 700 });
    leaveHistory("c");
    expect(held()).toEqual({ from: 1, to: 700, more: false });
  });
});

describe("a place far up in a chat", () => {
  /** What the Mac has. The numbers are those of all chats, and of this one there is every second. */
  let mac: ChatEvent[];
  let asked: string[];
  /** A Mac with an older Gorynych does not know `around`, and gives the end of the chat. */
  let isOld = false;
  /** An answer comes when it is let go. */
  let hold: Promise<void> | undefined;
  const all = events(4000).filter(({ seq }) => seq % 2 === 0);

  const answer = (path: string) => {
    const query = new URL(path, "http://mac").searchParams;
    const of = (name: string) => (query.has(name) && !(isOld && name !== "before" && name !== "limit") ? Number(query.get(name)) : undefined);
    const limit = of("limit")!;
    const [around, after] = [of("around"), of("after")];
    if (around === undefined && after === undefined) {
      const older = mac.filter(({ seq }) => seq < (of("before") ?? Number.POSITIVE_INFINITY));
      return { events: older.slice(-limit), more: older.length > limit };
    }
    if (after !== undefined) {
      const newer = mac.filter(({ seq }) => seq > after);
      return { events: newer.slice(0, limit), more: true, later: newer.length > limit };
    }
    const [older, newer] = [mac.filter(({ seq }) => seq < around!), mac.filter(({ seq }) => seq >= around!)];
    const half = limit / 2;
    return { events: [...older.slice(-half), ...newer.slice(0, half)], more: older.length > half, later: newer.length > half };
  };

  beforeEach(() => {
    [mac, asked, isOld, hold] = [all, [], false, undefined];
    vi.stubGlobal("fetch", async (path: string) => {
      asked.push(path);
      await hold;
      return new Response(JSON.stringify(answer(path)), { status: 200, headers: { "content-type": "application/json" } });
    });
    data.set({ ...emptyData, chats: [{ id: "c" } as Chat] });
    open(all.slice(-100), { more: true });
  });
  afterEach(() => vi.unstubAllGlobals());

  const far = () => {
    const { far } = data.get().history.c!;
    return far && { from: far.events[0]?.seq, to: far.events.at(-1)?.seq, more: far.more, status: far.status };
  };
  const inOrder = ({ events }: { events: ChatEvent[] }) => events.every(({ seq }, place) => place === 0 || seq - events[place - 1]!.seq === 2);

  it("comes with what stands around it in one request, and the end of the chat stays what it is", async () => {
    expect(reaches(data.get().history.c!, 1000)).toBe(false);
    await goFar("c", 1000);
    expect(asked).toEqual(["/api/chats/c/events?limit=300&around=1000"]);
    expect(far()).toEqual({ from: 700, to: 1298, more: true, status: "idle" });
    expect(held()).toEqual({ from: 3802, to: 4000, more: true });
    const now = data.get().history.c!;
    expect([700, 1000, 1001, 1298, 3802].map((seq) => reaches(now, seq))).toEqual([true, true, true, true, true]);
    expect([600, 1300, 3000].map((seq) => reaches(now, seq))).toEqual([false, false, false]);
  });

  it("is known to have gone when only its surroundings are there, also at the very beginning", async () => {
    mac = all.filter(({ seq }) => seq > 100);
    await goFar("c", 20);
    expect(far()).toMatchObject({ from: 102, more: false });
    expect(reaches(data.get().history.c!, 20)).toBe(true);
  });

  it("is read on from in both directions, until it is one with the end and nothing is missing", async () => {
    await goFar("c", 3400);
    expect(far()).toEqual({ from: 3100, to: 3698, more: true, status: "idle" });
    await loadOlder("c");
    expect(far()).toMatchObject({ from: 2900, to: 3698 });
    await loadLater("c");
    expect(far()).toBeUndefined();
    expect(held()).toEqual({ from: 2900, to: 4000, more: true });
    expect(inOrder(data.get().history.c!)).toBe(true);
    await loadOlder("c");
    expect(held(), "from now on it is the chat that goes on").toMatchObject({ from: 2700 });
  });

  it("is a part of the end at once when it is near to it", async () => {
    await goFar("c", 3700);
    expect(far()).toBeUndefined();
    expect(held()).toEqual({ from: 3400, to: 4000, more: true });
    expect(inOrder(data.get().history.c!)).toBe(true);
  });

  it("does not come back when somebody has left it, or has gone to another one, before the answer was there", async () => {
    let letGo = () => {};
    hold = new Promise((resolve) => (letGo = resolve));
    const first = goFar("c", 1000);
    leaveFar("c");
    letGo();
    await first;
    expect(far()).toBeUndefined();

    hold = new Promise((resolve) => (letGo = resolve));
    const [one, other] = [goFar("c", 1000), goFar("c", 2000)];
    letGo();
    await Promise.all([one, other]);
    expect(far()).toMatchObject({ from: 1700, to: 2298 });
  });

  it("says when it could not be read, and what was there stays", async () => {
    await goFar("c", 1000);
    mac = [];
    await loadLater("c");
    expect(far()).toEqual({ from: 700, to: 1298, more: true, status: "failed" });
    mac = all;
    await loadLater("c");
    expect(far()).toEqual({ from: 700, to: 1498, more: true, status: "idle" });
  });

  it("is gone to step by step on a Mac with an older Gorynych, which gives the end of the chat for it", async () => {
    isOld = true;
    data.set({ ...data.get(), chats: [{ id: "old" } as Chat], history: { old: data.get().history.c! } });
    for (let turn = 0; turn < 5 && !reaches(data.get().history.old!, 1000); turn += 1) await goFar("old", 1000);
    const { events, far } = data.get().history.old!;
    expect([far, events[0]!.seq, inOrder({ events })]).toEqual([undefined, 802, true]);
    expect(asked.map((path) => path.split("?")[1])).toEqual([
      "limit=300&around=1000",
      "limit=500&before=3802",
      "limit=500&before=2802",
      "limit=500&before=1802",
    ]);
  });

  it("stays under the eyes when the chat is read anew because somebody has gone back in it", async () => {
    await goFar("c", 1000);
    mac = [...all.filter(({ seq }) => seq < 1200), { ...all[0]!, seq: 5000, body: { kind: "user", text: "Иначе", to: ["m"] } }];
    data.set({ ...data.get(), chats: [{ id: "c", turned: 1 } as Chat] });
    await readAnew("c");
    // What stood below it was put aside, so it goes on to the end now.
    expect(far()).toBeUndefined();
    expect(held()).toMatchObject({ from: 700, to: 5000, more: true });
  });
});

/** A message, an action, an answer and the end of it, again and again. */
const rounds = (count: number): ChatEvent[] =>
  events(count * 4).map((event, place) => (place % 4 === 0 ? { ...event, body: { kind: "user", text: `${place}`, to: ["m"] } } : event));

describe("a chat that stays open while agents write", () => {
  beforeEach(() => data.set(emptyData));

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
