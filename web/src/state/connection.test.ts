import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hello, Push } from "@/api/types";
import { createConnection, type Wires } from "./connection";

interface Line {
  url: string;
  closed: boolean;
  /** The Mac is there: the stream begins, or nothing has happened for 15 seconds. */
  breathe(): void;
  send(push: Push): void;
  fail(): void;
}

const letIn: Hello = { connected: true, needs: null };

const snapshot = (lastSeq: number): Push => ({
  type: "snapshot",
  state: {
    accounts: [],
    projects: [],
    sources: [],
    bounds: { everywhere: {}, projects: {}, chats: {} },
    chats: [],
    roles: [],
    repeats: [],
    begun: [],
    logins: [],
    settings: {},
    language: "ru",
    voice: { ready: false, size: 0 },
    terminal: [],
    left: [],
  },
  live: [],
  lastSeq,
});

const never = () => new Promise<Hello>(() => {});

function setUp(options: { cursor?: number | null; gap?: () => boolean; patience?: number; trust?: number } = {}) {
  const lines: Line[] = [];
  /** For every question, whether it was called off. */
  const questions: AbortSignal[] = [];
  const mac = { cursor: options.cursor ?? null, hello: async () => letIn };
  const wires = {
    open: (url, on) => {
      const line: Line = {
        url,
        closed: false,
        breathe: () => on.alive(),
        send: (push) => on.message(JSON.stringify(push)),
        fail: () => on.error(),
      };
      lines.push(line);
      return () => {
        line.closed = true;
      };
    },
    hello: vi.fn((signal) => {
      questions.push(signal);
      return mac.hello();
    }),
    apply: vi.fn(() => ({ gap: options.gap?.() ?? false })),
    cursor: () => mac.cursor,
    onLost: vi.fn(),
    onShut: vi.fn(),
    patience: options.patience ?? 1500,
    trust: options.trust ?? 0,
  } satisfies Wires;
  return { connection: createConnection(wires), wires, lines, questions, mac, last: () => lines.at(-1)! };
}

/** Connected, with the first snapshot on the page. */
async function comeIn(options?: Parameters<typeof setUp>[0]) {
  const one = setUp(options);
  one.connection.start();
  await pass(0);
  one.last().breathe();
  one.last().send(snapshot(7));
  one.mac.cursor = 7;
  one.wires.hello.mockClear();
  one.wires.onLost.mockClear();
  return one;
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
    expect(wires.hello).toHaveBeenCalledTimes(5);
    await pass(3_600_000);
    // A Mac may sleep for hours, and nobody should pay for that with the battery of the phone.
    expect(wires.hello.mock.calls.length).toBeLessThan(500);
    expect(lines).toHaveLength(0);
    mac.hello = async () => letIn;
    await pass(8000);
    expect(lines).toHaveLength(1);
  });

  it("does not call off a question for the next one: on a slow line the first may be the one that gets through", async () => {
    const { connection, lines, questions, mac } = setUp();
    let answer = (_: Hello) => {};
    mac.hello = () => new Promise((resolve) => (answer = resolve));
    connection.start();
    const first = answer;
    await pass(9000);
    expect(questions).toHaveLength(4);
    expect(questions.some(({ aborted }) => aborted)).toBe(false);
    first(letIn);
    await pass(0);
    expect(lines).toHaveLength(1);
    // Nobody waits for the others any more, and each of them holds a connection.
    expect(questions.every(({ aborted }) => aborted)).toBe(true);
    await pass(2000);
    expect(questions).toHaveLength(4);
  });

  it("gets through with a new question when the ones before are stuck in what was broken", async () => {
    const { connection, lines, mac } = setUp();
    mac.hello = never;
    connection.start();
    await pass(2500);
    mac.hello = async () => letIn;
    await pass(500);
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

  it("is not worth a word from outside when it takes only a few seconds", async () => {
    const { last, lines, mac, wires } = await comeIn({ patience: 5000 });
    mac.hello = never;
    last().fail();
    await pass(2500);
    mac.hello = async () => letIn;
    await pass(1000);
    expect(lines).toHaveLength(2);
    last().send(snapshot(8));
    await pass(20_000);
    expect(wires.onLost).not.toHaveBeenCalledWith(true);
  });

  it("is over only when the page knows again how things are, and not when a stream has merely begun", async () => {
    const { last, mac, wires } = await comeIn();
    mac.hello = never;
    last().fail();
    await pass(2000);
    expect(wires.onLost).toHaveBeenLastCalledWith(true);
    mac.hello = async () => letIn;
    await pass(1000);
    last().breathe();
    await pass(1000);
    expect(wires.onLost).toHaveBeenLastCalledWith(true);
    last().send(snapshot(8));
    expect(wires.onLost).toHaveBeenLastCalledWith(false);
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

  it("takes two late answers about the old cookie for one", async () => {
    const { last, lines, mac, wires } = await comeIn();
    const answers: ((said: Hello) => void)[] = [];
    mac.hello = () => new Promise((resolve) => answers.push(resolve));
    last().fail();
    await pass(1500);
    expect(answers).toHaveLength(2);
    for (const answer of answers) answer({ connected: false, needs: "link_or_face" });
    mac.hello = async () => letIn;
    await pass(1000);
    expect(wires.onShut).not.toHaveBeenCalled();
    expect(lines).toHaveLength(2);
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

  it("keeps the line on the Mac itself when it has spoken a moment ago, and what is told goes on over it", async () => {
    const { connection, lines, last, wires } = await comeIn({ trust: 20_000 });
    await pass(15_000);
    last().breathe();
    await pass(10_000);
    connection.wake();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.closed).toBe(false);
    wires.apply.mockClear();
    last().send(snapshot(8));
    expect(wires.apply).toHaveBeenCalledTimes(1);
  });

  it("begins a new line there when the old one has been silent for longer, as after a sleep, or when it is asked to", async () => {
    const { connection, lines } = await comeIn({ trust: 20_000 });
    vi.setSystemTime(Date.now() + 8 * 3_600_000);
    connection.wake();
    expect(lines).toHaveLength(2);
    expect(lines[0]!.closed).toBe(true);
    // Not a word has come over the new one yet, so nothing is known of it.
    connection.wake();
    expect(lines).toHaveLength(3);
    lines[2]!.send(snapshot(9));
    connection.wake(true);
    expect(lines).toHaveLength(4);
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
  it("is none as long as the Mac says that it is there", async () => {
    const { last, lines, wires } = await comeIn();
    for (let minute = 0; minute < 40; minute += 1) {
      await pass(15_000);
      last().breathe();
    }
    expect(wires.hello).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(wires.onLost).not.toHaveBeenCalledWith(true);
  });

  it("of a line that is only slow ends by itself, and nothing is loaded anew", async () => {
    const { last, lines, mac, wires } = await comeIn();
    mac.hello = never;
    await pass(40_000);
    expect(wires.onLost).toHaveBeenLastCalledWith(true);
    expect(lines[0]!.closed).toBe(false);
    last().breathe();
    expect(wires.onLost).toHaveBeenLastCalledWith(false);
    wires.hello.mockClear();
    await pass(20_000);
    expect(wires.hello).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
  });

  it("of a stream that has died without a word ends with another one, because the Mac answers", async () => {
    const { last, lines, wires } = await comeIn();
    await pass(24_000);
    expect(lines).toHaveLength(1);
    await pass(1000);
    expect(lines[0]!.closed).toBe(true);
    expect(lines).toHaveLength(2);
    expect(last().url).toBe("/api/stream?after=7");
    last().send(snapshot(9));
    await pass(5000);
    expect(wires.onLost).not.toHaveBeenCalledWith(true);
  });

  it("at the beginning of a stream is noticed soon: iOS may give the page a connection that died in the pocket", async () => {
    const { connection, last, lines, mac } = await comeIn();
    connection.wake();
    await pass(2900);
    expect(lines).toHaveLength(2);
    await pass(200);
    expect(lines).toHaveLength(3);
    // This one begins, and what it has to tell is long and comes slowly.
    last().breathe();
    mac.hello = never;
    await pass(20_000);
    expect(last().closed).toBe(false);
    last().send(snapshot(30));
    expect(lines).toHaveLength(3);
  });

  it("is a break when the Mac does not answer either", async () => {
    const { lines, mac, wires } = await comeIn();
    mac.hello = () => Promise.reject(new Error("asleep"));
    await pass(26_000);
    expect(wires.onLost).not.toHaveBeenCalledWith(true);
    await pass(1000);
    expect(wires.onLost).toHaveBeenLastCalledWith(true);
    mac.hello = async () => letIn;
    await pass(1000);
    expect(lines).toHaveLength(2);
  });

  it("of streams that never begin does not turn into a storm of new ones", async () => {
    const { connection, lines } = setUp();
    connection.start();
    await pass(120_000);
    expect(lines.length).toBeLessThan(9);
  });
});
