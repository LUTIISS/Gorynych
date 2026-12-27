import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mode } from "@/api/types";
import { createWishes } from "./wishes";

/** A Mac that answers when the test tells it to. */
function setUp() {
  const mac = { choice: "ask" as Mode, rev: 1 };
  const calls: { mode: Mode; agree(): void; refuse(): void }[] = [];
  let shown: Record<string, Mode> = {};
  const failed = vi.fn();
  const wishes = createWishes<Mode>({
    change: (_id, mode) =>
      new Promise((agree, refuse) => {
        calls.push({ mode, agree: () => agree(undefined), refuse: () => refuse(new Error("нет")) });
      }),
    known: () => ({ ...mac }),
    show: (next) => {
      shown = next;
    },
    failed,
  });
  const push = (mode: Mode) => {
    mac.choice = mode;
    mac.rev += 1;
    wishes.look();
  };
  return { wishes, calls, failed, push, shown: () => shown.m };
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("choosing a mode", () => {
  it("is shown at once and stays until the Mac says the same", async () => {
    const { wishes, calls, push, shown } = setUp();
    wishes.wish(["m"], "plan");
    expect(shown()).toBe("plan");
    calls[0]!.agree();
    await tick();
    expect(shown()).toBe("plan");
    push("plan");
    expect(shown()).toBeUndefined();
  });

  it("is taken back when the Mac refuses", async () => {
    const { wishes, calls, failed, shown } = setUp();
    wishes.wish(["m"], "plan");
    calls[0]!.refuse();
    await tick();
    expect(shown()).toBeUndefined();
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it("gives way to a newer choice made elsewhere", async () => {
    const { wishes, calls, push, shown } = setUp();
    wishes.wish(["m"], "plan");
    calls[0]!.agree();
    await tick();
    push("edits");
    expect(shown()).toBeUndefined();
  });

  it("is not confused by news that come before the Mac has agreed", async () => {
    const { wishes, calls, push, shown } = setUp();
    wishes.wish(["m"], "plan");
    // The member has begun to work, and its old mode comes along.
    push("ask");
    expect(shown()).toBe("plan");
    push("plan");
    calls[0]!.agree();
    await tick();
    expect(shown()).toBeUndefined();
  });
});

describe("going round with Shift+Tab", () => {
  it("never lets the Mac hear a mode that was only passed through", async () => {
    const { wishes, calls, shown } = setUp();
    for (const mode of ["edits", "auto", "plan"] as const) {
      wishes.wish(["m"], mode, 400);
      expect(shown()).toBe(mode);
      await tick(150);
    }
    expect(calls).toHaveLength(0);
    await tick(400);
    expect(calls.map(({ mode }) => mode)).toEqual(["plan"]);
  });

  it("asks for nothing after a whole round", async () => {
    const { wishes, calls, shown } = setUp();
    for (const mode of ["edits", "auto", "plan", "ask"] as const) wishes.wish(["m"], mode, 400);
    await tick(400);
    expect(calls).toHaveLength(0);
    expect(shown()).toBeUndefined();
  });
});

describe("two choices one after another", () => {
  it("never travel at the same time, and the last one wins", async () => {
    const { wishes, calls, push, shown } = setUp();
    wishes.wish(["m"], "auto");
    wishes.wish(["m"], "plan");
    wishes.wish(["m"], "ask");
    expect(calls.map(({ mode }) => mode)).toEqual(["auto"]);
    push("auto");
    calls[0]!.agree();
    await tick();
    expect(calls.map(({ mode }) => mode)).toEqual(["auto", "ask"]);
    expect(shown()).toBe("ask");
    push("ask");
    calls[1]!.agree();
    await tick();
    expect(shown()).toBeUndefined();
    expect(calls).toHaveLength(2);
  });

  it("go back to the known mode when the second is refused", async () => {
    const { wishes, calls, push, failed, shown } = setUp();
    wishes.wish(["m"], "edits");
    wishes.wish(["m"], "auto");
    push("edits");
    calls[0]!.agree();
    await tick();
    calls[1]!.refuse();
    await tick();
    expect(shown()).toBeUndefined();
    expect(failed).toHaveBeenCalledTimes(1);
  });
});

describe("before a message goes", () => {
  it("hurries a mode that is still settling, and waits for the Mac", async () => {
    const { wishes, calls } = setUp();
    wishes.wish(["m"], "plan", 400);
    const done = vi.fn();
    void wishes.settled(["m"]).then(done);
    await tick();
    expect(calls.map(({ mode }) => mode)).toEqual(["plan"]);
    expect(done).not.toHaveBeenCalled();
    calls[0]!.agree();
    await tick();
    expect(done).toHaveBeenCalledWith(true);
    // The time of the choice comes later all the same, and there is nothing left to do.
    await tick(500);
    expect(calls).toHaveLength(1);
  });

  it("waits for the last choice, not for one that is on its way", async () => {
    const { wishes, calls } = setUp();
    wishes.wish(["m"], "auto");
    wishes.wish(["m"], "plan", 400);
    const done = vi.fn();
    void wishes.settled(["m"]).then(done);
    calls[0]!.agree();
    await tick();
    expect(done).not.toHaveBeenCalled();
    expect(calls.map(({ mode }) => mode)).toEqual(["auto", "plan"]);
    calls[1]!.agree();
    await tick();
    expect(done).toHaveBeenCalledWith(true);
  });

  it("tells that the Mac has refused", async () => {
    const { wishes, calls } = setUp();
    wishes.wish(["m"], "plan");
    const done = vi.fn();
    void wishes.settled(["m"]).then(done);
    calls[0]!.refuse();
    await tick();
    expect(done).toHaveBeenCalledWith(false);
    // After that the known mode is shown again, so the next try may go.
    expect(await wishes.settled(["m"])).toBe(true);
  });

  it("does not wait for the news of what the Mac has agreed to, nor for nothing at all", async () => {
    const { wishes, calls } = setUp();
    expect(await wishes.settled(["m"])).toBe(true);
    wishes.wish(["m"], "plan");
    calls[0]!.agree();
    await tick();
    expect(await wishes.settled(["m"])).toBe(true);
    expect(calls).toHaveLength(1);
  });
});
