import { afterEach, describe, expect, it, vi } from "vitest";
import { createShelves, newest } from "./shelves";

/** Answers when the test says so. */
function asked() {
  const waiting: { id: string; anew: boolean; answer(value: string): void; refuse(): void }[] = [];
  const read = (id: string, anew: boolean) =>
    new Promise<string>((resolve, reject) => {
      waiting.push({ id, anew, answer: resolve, refuse: () => reject(new Error("no")) });
    });
  return { waiting, read };
}
const settled = () => new Promise((resolve) => setTimeout(resolve));

afterEach(() => vi.useRealTimers());

describe("a shelf", () => {
  it("is asked for once while the answer is on its way, and not again while it is fresh", async () => {
    const { waiting, read } = asked();
    const shelves = createShelves(read, 60_000);
    void shelves.load("a");
    void shelves.load("a");
    expect(waiting).toHaveLength(1);
    waiting[0]!.answer("первое");
    await settled();
    await shelves.load("a");
    expect(waiting).toHaveLength(1);
    void shelves.load("a", true);
    expect(waiting.map(({ anew }) => anew)).toEqual([false, true]);
  });

  it("asks once for what never changes, and never again", async () => {
    const { waiting, read } = asked();
    const shelves = createShelves(read, Number.POSITIVE_INFINITY);
    void shelves.load("a");
    waiting[0]!.answer("навсегда");
    await settled();
    await shelves.load("a");
    expect(waiting).toHaveLength(1);
    expect(shelves.get("a").value).toBe("навсегда");
  });

  it("asks for two at a time, so that a message never waits behind a dozen projects", async () => {
    const { waiting, read } = asked();
    const shelves = createShelves(read, 60_000);
    for (const id of ["a", "b", "c", "d"]) void shelves.load(id);
    expect(waiting.map(({ id }) => id)).toEqual(["a", "b"]);
    waiting[0]!.answer("");
    await settled();
    expect(waiting.map(({ id }) => id)).toEqual(["a", "b", "c"]);
    // One that is refused makes way as well.
    waiting[1]!.refuse();
    await settled();
    expect(waiting.map(({ id }) => id)).toEqual(["a", "b", "c", "d"]);
  });

  it("asks once more when something is new while the answer is on its way, because that one may be from before", async () => {
    const { waiting, read } = asked();
    const shelves = createShelves(read, 60_000);
    void shelves.load("a");
    void shelves.load("a", true);
    void shelves.load("a", true);
    expect(waiting).toHaveLength(1);
    waiting[0]!.answer("старое");
    await settled();
    expect(waiting.map(({ anew }) => anew)).toEqual([false, true]);
    waiting[1]!.answer("новое");
    await settled();
    expect(waiting).toHaveLength(2);
  });

  it("keeps a change of one's own when an answer from before it comes later", async () => {
    const { waiting, read } = asked();
    const shelves = createShelves(read, 60_000);
    void shelves.load("a");
    waiting[0]!.answer("старое");
    await settled();
    void shelves.load("a", true);
    shelves.change("a", (value) => `${value}, переставлено`);
    expect(shelves.get("a").value).toBe("старое, переставлено");
    waiting[1]!.answer("тоже старое");
    await settled();
    expect(shelves.get("a").value).toBe("тоже старое, переставлено");
    // The next one has been asked for afterwards, and knows it by itself.
    void shelves.load("a", true);
    waiting[2]!.answer("новое");
    await settled();
    expect(shelves.get("a").value).toBe("новое");
  });

  it("is believed when it is the newest of several, whichever was asked for first", () => {
    const [before, now] = [{ value: "до", at: 1, isLoading: false }, { value: "сейчас", at: 2, isLoading: false }];
    const isComing = { at: 0, isLoading: true };
    expect(newest([before, now, isComing])).toBe("сейчас");
    expect(newest([now, before])).toBe("сейчас");
    expect(newest([isComing])).toBeUndefined();
  });

  it("asks again after a failure, although nothing has become old", async () => {
    const { waiting, read } = asked();
    const shelves = createShelves(read, 60_000);
    void shelves.load("a");
    waiting[0]!.refuse();
    await settled();
    void shelves.load("a");
    expect(waiting).toHaveLength(2);
  });
});
