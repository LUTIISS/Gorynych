import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Problem } from "@/api/request";
import { type Asking, createAsker } from "./asker";

const noConnection = () => Promise.reject(new Problem("no_connection", "Нет связи с Mac."));
const calledOff = () => Promise.reject(new DOMException("", "NotAllowedError"));

function setUp() {
  let count = 0;
  const way = {
    question: vi.fn(async () => {
      count += 1;
      return `question ${count}`;
    }),
    answer: vi.fn(async (question: string, _signal: AbortSignal) => `answer to ${question}`),
    hand: vi.fn(async (_answer: string) => {}),
  };
  const said: Asking[] = [];
  const why = vi.fn((error: unknown, took: number) => `${error instanceof Error ? error.name : ""} ${took}`);
  const asker = createAsker(way, { change: (asking) => said.push(asking), why });
  return { asker, way, last: () => said.at(-1) };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("asking without a touch", () => {
  it("happens as soon as the question is there, and the answer goes to the Mac", async () => {
    const { asker, way, last } = setUp();
    asker.begin(true);
    await pass(0);
    expect(way.answer.mock.calls[0]![0]).toBe("question 1");
    expect(way.hand.mock.calls).toEqual([["answer to question 1"]]);
    // The next screen is on its way, and until then nothing can be pressed twice.
    expect(last()?.step).toBe("checking");
  });

  it("happens once, and a refusal is not worth a word: nobody has touched anything", async () => {
    const { asker, way, last } = setUp();
    way.answer.mockImplementation(calledOff);
    asker.begin(true);
    await pass(600_000);
    expect(way.answer).toHaveBeenCalledTimes(1);
    expect(last()).toEqual({ step: "idle", problem: undefined, offline: false });
    expect(way.hand).not.toHaveBeenCalled();
  });

  it("does not happen where it is not wanted", async () => {
    const { asker, way } = setUp();
    asker.begin(false);
    await pass(60_000);
    expect(way.question).toHaveBeenCalledTimes(1);
    expect(way.answer).not.toHaveBeenCalled();
  });
});

describe("a touch", () => {
  it("is answered in the same moment, because Safari lets a page ask only then", async () => {
    const { asker, way } = setUp();
    asker.begin(false);
    await pass(0);
    asker.press();
    // Not a turn of the loop later.
    expect(way.answer).toHaveBeenCalledTimes(1);
  });

  it("asks with a new question when the old one has been lying there for long", async () => {
    const { asker, way } = setUp();
    asker.begin(false);
    await pass(61_000);
    asker.press();
    await pass(0);
    expect(way.answer.mock.calls[0]![0]).toBe("question 2");
  });

  it("asks once, however often it comes", async () => {
    const { asker, way } = setUp();
    asker.begin(false);
    await pass(0);
    way.answer.mockImplementation(() => new Promise(() => {}));
    asker.press();
    asker.press();
    await pass(0);
    expect(way.answer).toHaveBeenCalledTimes(1);
  });

  it("gets words when nothing comes of it, with the time the system has asked", async () => {
    const { asker, way, last } = setUp();
    way.answer.mockImplementation(
      () => new Promise((_, no) => setTimeout(() => no(new DOMException("", "NotAllowedError")), 7000)),
    );
    asker.begin(false);
    await pass(0);
    asker.press();
    expect(last()?.step).toBe("asking");
    await pass(7000);
    expect(last()).toEqual({ step: "idle", problem: "NotAllowedError 7000", offline: false });
    // The question was not answered, so it is still good.
    asker.press();
    expect(way.question).toHaveBeenCalledTimes(1);
  });
});

describe("the Mac", () => {
  it("gets a new question answered after it has refused an answer", async () => {
    const { asker, way, last } = setUp();
    way.hand.mockRejectedValueOnce(new Problem("refused", "Проверка устарела."));
    asker.begin(true);
    await pass(0);
    // Also without a touch: here the person has done something, and it was in vain.
    expect(last()?.problem).toMatch(/^Problem/);
    asker.press();
    await pass(0);
    expect(way.hand.mock.lastCall).toEqual(["answer to question 2"]);
  });

  it("is asked again by itself while it does not answer, and then the person is asked", async () => {
    const { asker, way, last } = setUp();
    way.question.mockImplementation(noConnection);
    asker.begin(true);
    await pass(10_000);
    expect(way.question.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(way.question.mock.calls.length).toBeLessThanOrEqual(5);
    expect(last()).toEqual({ step: "idle", problem: undefined, offline: true });
    way.question.mockImplementation(async () => "at last");
    await pass(8000);
    expect(last()?.offline).toBe(false);
    expect(way.answer.mock.calls[0]![0]).toBe("at last");
  });

  it("may say that there is nothing to ask", async () => {
    const { asker, way, last } = setUp();
    way.question.mockRejectedValue(new Problem("refused", "Сначала открой ссылку с Mac"));
    asker.begin(false);
    await pass(60_000);
    expect(way.question).toHaveBeenCalledTimes(1);
    expect(last()).toEqual({ step: "idle", problem: "Problem 0", offline: false });
  });
});

it("a screen that has gone calls the system off and says nothing more", async () => {
  const { asker, way, last } = setUp();
  let signal: AbortSignal | undefined;
  way.answer.mockImplementation((_, given) => {
    signal = given;
    return new Promise((yes) => setTimeout(() => yes("too late"), 1000));
  });
  asker.begin(true);
  await pass(0);
  asker.end();
  expect(signal?.aborted).toBe(true);
  const before = last();
  await pass(1000);
  expect(way.hand).not.toHaveBeenCalled();
  expect(last()).toBe(before);
});
