import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hello, Push } from "@/api/types";
import { createConnection, type Wires } from "./connection";

interface Line {
  url: string;
  closed: boolean;
  send(push: Push): void;
  fail(): void;
}

const letIn: Hello = { connected: true, needs: null };

const snapshot = (lastSeq: number): Push => ({
  type: "snapshot",
  state: {
    accounts: [],
    projects: [],
    chats: [],
    roles: [],
    repeats: [],
    logins: [],
    settings: {},
    language: "ru",
    voice: { ready: false, size: 0 },
    terminal: [],
  },
  live: [],
  lastSeq,
});

function setUp(options: { cursor?: number | null; gap?: () => boolean } = {}) {
  const lines: Line[] = [];
  const mac = { cursor: options.cursor ?? null, hello: async () => letIn };
  const wires = {
    open: (url, on) => {
      const line: Line = {
        url,
        closed: false,
        send: (push) => on.message(JSON.stringify(push)),
        fail: () => on.error(),
      };
      lines.push(line);
      return () => {
        line.closed = true;
      };
    },
    hello: vi.fn(() => mac.hello()),
    apply: vi.fn(() => ({ gap: options.gap?.() ?? false })),
    cursor: () => mac.cursor,
    onLost: vi.fn(),
    onShut: vi.fn(),
  } satisfies Wires;
  return { connection: createConnection(wires), wires, lines, mac, last: () => lines.at(-1)! };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("connecting", () => {
  it("asks for everything the first time", async () => {
    const { connection, last } = setUp();
    connection.start();
    await pass(0);
    expect(last().url).toBe("/api/stream");
  });

  it("does not open the stream while the Mac wants something first, and says what", async () => {
    for (const needs of [null, "link_or_face", "make_key", "show_face"] as const) {
      const { connection, lines, mac, wires } = setUp();
      mac.hello = async () => ({ connected: false, needs });
      connection.start();
      await pass(60_000);
      expect(wires.onShut.mock.calls).toEqual([[needs]]);
      expect(wires.hello).toHaveBeenCalledTimes(1);
      expect(wires.onLost).not.toHaveBeenCalledWith(true);
      expect(lines).toHaveLength(0);
    }
  });

  it("keeps trying while the Mac does not answer, with growing pauses", async () => {
    const { connection, lines, mac, wires } = setUp();
    mac.hello = () => Promise.reject(new Error("asleep"));
    connection.start();
    await pass(16_000);
    expect(wires.hello.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(wires.hello.mock.calls.length).toBeLessThanOrEqual(7);
    expect(lines).toHaveLength(0);
    mac.hello = async () => letIn;
    await pass(8000);
    expect(lines).toHaveLength(1);
  });
});

describe("a broken stream", () => {
  it("comes back at once and asks only for what is missing", async () => {
    const { connection, lines, last, mac, wires } = setUp();
    connection.start();
    await pass(0);
    last().send(snapshot(7));
    mac.cursor = 12;
    last().fail();
    await pass(0);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.closed).toBe(true);
    expect(last().url).toBe("/api/stream?after=12");
    last().send(snapshot(15));
    await pass(5000);
    expect(wires.onLost).not.toHaveBeenCalledWith(true);
  });

  it("says so only when the break is long enough to notice, and says when it is over", async () => {
    const { connection, last, mac, wires } = setUp();
    connection.start();
    await pass(0);
    last().send(snapshot(7));
    mac.hello = () => Promise.reject(new Error("no network"));
    last().fail();
    await pass(1400);
    expect(wires.onLost).not.toHaveBeenCalledWith(true);
    await pass(200);
    expect(wires.onLost).toHaveBeenLastCalledWith(true);
    mac.hello = async () => letIn;
    await pass(8000);
    last().send(snapshot(9));
    expect(wires.onLost).toHaveBeenLastCalledWith(false);
  });

  it("stops when the device was disconnected meanwhile", async () => {
    const { connection, lines, last, mac, wires } = setUp();
    connection.start();
    await pass(0);
    last().send(snapshot(7));
    mac.cursor = 7;
    mac.hello = async () => ({ connected: false, needs: null });
    last().fail();
    await pass(60_000);
    expect(wires.onShut.mock.calls).toEqual([[null]]);
    expect(lines).toHaveLength(1);
  });

  it("does not take the page for a stranger while the cookie of the browser is just being changed", async () => {
    const { connection, lines, last, mac, wires } = setUp();
    connection.start();
    await pass(0);
    last().send(snapshot(7));
    mac.cursor = 7;
    // Another page has shown a face: its new cookie is not here yet, and the old one is dead.
    mac.hello = async () => ({ connected: false, needs: "link_or_face" });
    last().fail();
    await pass(300);
    mac.hello = async () => letIn;
    await pass(1000);
    expect(wires.onShut).not.toHaveBeenCalled();
    expect(lines).toHaveLength(2);
    expect(last().url).toBe("/api/stream?after=7");
  });

  it("asks for the face at once when that is all that is missing", async () => {
    const { connection, last, mac, wires } = setUp();
    connection.start();
    await pass(0);
    last().send(snapshot(7));
    mac.cursor = 7;
    mac.hello = async () => ({ connected: false, needs: "show_face" });
    last().fail();
    await pass(0);
    expect(wires.onShut.mock.calls).toEqual([["show_face"]]);
  });

  it("hears nothing more from the line it has left", async () => {
    const { connection, lines, last, wires } = setUp();
    connection.start();
    await pass(0);
    last().send(snapshot(7));
    connection.wake();
    lines[0]!.send(snapshot(8));
    lines[0]!.fail();
    await pass(0);
    expect(wires.apply).toHaveBeenCalledTimes(1);
    expect(lines).toHaveLength(2);
  });
});

describe("a missed piece of an answer", () => {
  it("is brought back by a new snapshot", async () => {
    let gap = false;
    const { connection, lines, last, mac } = setUp({ gap: () => gap });
    connection.start();
    await pass(0);
    last().send(snapshot(7));
    mac.cursor = 7;
    gap = true;
    last().send({ type: "live", chatId: "c", memberId: "m", block: 0, at: 9, text: "…" });
    gap = false;
    await pass(0);
    expect(lines).toHaveLength(2);
    expect(last().url).toBe("/api/stream?after=7");
  });

  it("does not turn into a storm of reconnects", async () => {
    const { connection, lines, last } = setUp({ gap: () => true });
    connection.start();
    for (let second = 0; second < 30; second += 1) {
      await pass(1000);
      if (!last().closed) last().send(snapshot(1));
    }
    expect(lines.length).toBeLessThan(10);
  });
});

describe("coming back to the page", () => {
  it("reconnects at once with what it has", async () => {
    const { connection, lines, last, mac } = setUp();
    connection.start();
    await pass(0);
    last().send(snapshot(7));
    mac.cursor = 20;
    connection.wake();
    expect(lines[0]!.closed).toBe(true);
    expect(last().url).toBe("/api/stream?after=20");
  });

  it("does not wait for the pause that was already running", async () => {
    const { connection, lines, mac } = setUp();
    mac.hello = () => Promise.reject(new Error("no network"));
    connection.start();
    await pass(3000);
    expect(lines).toHaveLength(0);
    connection.wake();
    expect(lines).toHaveLength(1);
  });
});

describe("silence", () => {
  it("is checked, and a Mac that does not answer counts as a break", async () => {
    const { connection, lines, last, mac, wires } = setUp();
    connection.start();
    await pass(0);
    last().send(snapshot(7));
    wires.hello.mockClear();
    await pass(20_000);
    expect(wires.hello).toHaveBeenCalledTimes(1);
    expect(lines).toHaveLength(1);
    mac.hello = () => Promise.reject(new Error("asleep"));
    await pass(22_000);
    expect(lines[0]!.closed).toBe(true);
    expect(wires.onLost).toHaveBeenLastCalledWith(true);
  });
});
