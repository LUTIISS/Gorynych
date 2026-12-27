import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Problem } from "@/api/request";
import { createSender, type Piece, type Taken } from "./sender";
import { RATE } from "./sound";

/** Every sample has its own number, so that one sees whether any is missing or comes twice. */
const say = (from: number, samples: number) => Int16Array.from({ length: samples }, (_, at) => (from + at) % 30_000);
/** So much comes from the microphone at once. Three of them are worth a request. */
const BIT = RATE / 25;
const NO_WAY = new Problem("no_connection", "Нет связи с Mac.");

/** A Mac at the end of a way that the test opens and closes. */
function desk(bit = BIT) {
  const pieces: Piece[] = [];
  let got: number[] = [];
  const told: string[] = [];
  const gone = new AbortController();
  let answers: ((error?: unknown) => void)[] = [];
  let isSlow = false;
  // What it has already is not taken twice, and behind a gap nothing is.
  const take = ({ at, sound }: Piece) => {
    if (at <= got.length) got = got.concat([...sound.subarray(got.length - at)]);
  };
  const send = (piece: Piece, calledOff: AbortSignal) =>
    new Promise<Taken>((resolve, reject) => {
      pieces.push(piece);
      calledOff.addEventListener("abort", () => reject(calledOff.reason));
      answers.push((error) => {
        if (error) return reject(error);
        take(piece);
        const isAll = piece.isLast && got.length === piece.at + piece.sound.length;
        // It says a text once, as the real one does.
        const text = piece.seen === got.length ? undefined : `${got.length}`;
        resolve({ have: got.length, text, version: got.length, done: (isAll && !isSlow) || undefined });
      });
    });
  const sender = createSender(send, (text) => told.push(text), gone.signal);
  let said = 0;
  const rest = () => vi.advanceTimersByTimeAsync(0);
  return {
    pieces,
    told,
    gone,
    sender,
    take,
    /** So many bits, one after another. */
    say(bits: number) {
      for (let time = 0; time < bits; time += 1) {
        sender.push(say(said, bit));
        said += bit;
      }
    },
    async answer(error?: unknown) {
      const [first, ...others] = answers;
      answers = others;
      first!(error);
      await rest();
    },
    waiting: () => answers.length,
    /** The Mac has everything and still writes. */
    slow: (yes: boolean) => (isSlow = yes),
    forget: () => (got = []),
    rest,
    get isWhole() {
      return got.length === said && got.every((sample, at) => sample === at % 30_000);
    },
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const none = () => new AbortController().signal;

describe("what is said on its way to the Mac", () => {
  it("goes while one speaks, one request at a time, and at the end only the rest is left", async () => {
    const d = desk();
    d.say(2);
    expect(d.pieces).toHaveLength(0);
    d.say(1);
    expect(d.pieces.map(({ at, sound }) => [at, sound.length])).toEqual([[0, 3 * BIT]]);
    // The way is slow. What is said meanwhile goes with the next one.
    d.say(20);
    expect(d.waiting()).toBe(1);
    await d.answer();
    expect(d.told).toEqual([`${3 * BIT}`]);
    expect(d.pieces.at(-1)).toMatchObject({ at: 3 * BIT, isLast: false });
    expect(d.pieces.at(-1)!.sound).toHaveLength(20 * BIT);
    d.say(1);
    const text = d.sender.finish(none());
    await d.answer();
    expect(d.pieces.at(-1)).toMatchObject({ at: 23 * BIT, isLast: true });
    expect(d.pieces.at(-1)!.sound).toHaveLength(BIT);
    await d.answer();
    expect(await text).toBe(`${24 * BIT}`);
    expect(d.isWhole).toBe(true);
  });

  it("is not lost when the way breaks, also when the Mac had it already", async () => {
    const d = desk();
    d.say(3);
    await d.answer(NO_WAY);
    d.say(5);
    expect(d.waiting()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(d.pieces.at(-1)).toMatchObject({ at: 0 });
    // It arrives, and only the answer is lost.
    d.take(d.pieces.at(-1)!);
    await d.answer(NO_WAY);
    await vi.advanceTimersByTimeAsync(1000);
    await d.answer();
    expect(d.isWhole).toBe(true);

    d.say(1);
    const text = d.sender.finish(none());
    await d.rest();
    await d.answer(NO_WAY);
    await vi.advanceTimersByTimeAsync(1000);
    await d.answer();
    expect(await text).toBe(`${9 * BIT}`);
    expect(d.isWhole).toBe(true);
  });

  it("asks again as long as the Mac still writes, and sends nothing twice for that", async () => {
    const d = desk();
    d.slow(true);
    d.say(3);
    await d.answer();
    const text = d.sender.finish(none());
    await d.rest();
    for (let time = 0; time < 10; time += 1) await d.answer();
    expect(d.pieces.slice(1).every(({ at, sound, isLast }) => at === 3 * BIT && sound.length === 0 && isLast)).toBe(true);
    d.slow(false);
    await d.answer();
    expect(await text).toBe(`${3 * BIT}`);
  });

  it("goes in parts after a long break, so that another break does not undo all of it", async () => {
    // Not every microphone gives round numbers, so a part ends in the middle of what has come from it.
    const d = desk(641);
    d.say(3);
    d.say(1255);
    await d.answer(NO_WAY);
    const text = d.sender.finish(none());
    await vi.advanceTimersByTimeAsync(1000);
    while (d.waiting() > 0) await d.answer();
    expect(await text).toBe(`${1258 * 641}`);
    const parts = d.pieces.slice(1).map(({ sound, isLast }) => [sound.length, isLast]);
    const whole = Array.from({ length: 5 }, () => [10 * RATE, false]);
    expect(parts).toEqual([...whole, [1258 * 641 - 50 * RATE, true]]);
    expect(d.isWhole).toBe(true);
  });

  it("goes in smaller parts when the way is too slow for a large one", async () => {
    const d = desk();
    d.say(3);
    d.say(25 * 30);
    await d.answer();
    const lengths = () => d.pieces.slice(1).map(({ sound }) => sound.length / RATE);
    for (let time = 0; time < 4; time += 1) {
      await vi.advanceTimersByTimeAsync(15_000);
      await d.answer(NO_WAY);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(lengths()).toEqual([10, 5, 2.5, 2, 2]);
    await d.answer();
    // Without a way at all it is lost at once, and that says nothing about how fast it is.
    await d.answer(NO_WAY);
    await vi.advanceTimersByTimeAsync(1000);
    expect(lengths().at(-1)).toBe(2);
    const other = desk();
    other.say(3);
    other.say(25 * 30);
    for (let time = 0; time < 4; time += 1) {
      await other.answer(NO_WAY);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(other.pieces.at(-1)!.sound.length).toBe(10 * RATE);
  });

  it("goes once more from the beginning when the Mac has begun anew", async () => {
    const d = desk();
    d.say(3);
    await d.answer();
    d.say(4);
    d.forget();
    // It has nothing of what came before, so it cannot take what comes now.
    await d.answer();
    expect(d.pieces.at(-1)).toMatchObject({ at: 0 });
    await d.answer();
    const text = d.sender.finish(none());
    d.forget();
    await d.rest();
    while (d.waiting() > 0) await d.answer();
    expect(await text).toBe(`${7 * BIT}`);
    expect(d.isWhole).toBe(true);
  });

  it("is not sent any more when the Mac refuses it, until the person has finished and once more when they ask", async () => {
    const d = desk();
    d.say(3);
    await d.answer(new Problem("refused", "Не хватило памяти."));
    d.say(50);
    await vi.advanceTimersByTimeAsync(5000);
    expect(d.pieces).toHaveLength(1);
    const refused = d.sender.finish(none());
    refused.catch(() => {});
    await d.rest();
    await d.answer(new Problem("refused", "Не хватило памяти."));
    await expect(refused).rejects.toThrow("Не хватило памяти.");
    const text = d.sender.finish(none());
    await d.rest();
    await d.answer();
    expect(await text).toBe(`${53 * BIT}`);
  });

  it("gives up after a while without a way, and keeps everything for another try", async () => {
    const d = desk();
    d.say(30);
    const lost = d.sender.finish(none());
    lost.catch(() => {});
    for (let time = 0; time < 11; time += 1) {
      while (d.waiting() > 0) await d.answer(NO_WAY);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(d.pieces.length).toBeGreaterThan(8);
    while (d.waiting() > 0) await d.answer(NO_WAY);
    await vi.advanceTimersByTimeAsync(2000);
    while (d.waiting() > 0) await d.answer(NO_WAY);
    await expect(lost).rejects.toThrow("Нет связи с Mac.");
    const text = d.sender.finish(none());
    await d.rest();
    await d.answer();
    expect(await text).toBe(`${30 * BIT}`);
  });

  it("says which text it has, so that the Mac need not send it again, and knows it all the same", async () => {
    const d = desk();
    d.say(3);
    await d.answer();
    expect(d.pieces.map(({ seen }) => seen)).toEqual([undefined]);
    // The Mac has understood nothing new.
    d.slow(true);
    const text = d.sender.finish(none());
    await d.rest();
    expect(d.pieces.at(-1)!.seen).toBe(3 * BIT);
    await d.answer();
    expect(d.told).toEqual([`${3 * BIT}`, `${3 * BIT}`]);
    // One that has begun anew counts from the beginning, and has to say everything once more.
    d.forget();
    d.slow(false);
    await d.answer();
    await d.answer();
    expect(d.pieces.at(-1)!.seen).toBeUndefined();
    expect(await text).toBe(`${3 * BIT}`);
  });

  it("is not given up because the phone was put away meanwhile", async () => {
    const d = desk();
    d.say(3);
    const text = d.sender.finish(none());
    await d.answer();
    // The page is stopped in the middle, and what was on its way is gone when it goes on.
    vi.setSystemTime(Date.now() + 60 * 60_000);
    await d.answer(NO_WAY);
    await vi.advanceTimersByTimeAsync(1000);
    await d.answer();
    expect(await text).toBe(`${3 * BIT}`);
  });

  it("stops the moment the person throws it away", async () => {
    const d = desk();
    d.say(3);
    d.gone.abort();
    await d.rest();
    d.say(30);
    await vi.advanceTimersByTimeAsync(5000);
    expect(d.pieces).toHaveLength(1);

    const other = desk();
    other.say(3);
    await other.answer();
    const calledOff = new AbortController();
    const never = other.sender.finish(calledOff.signal);
    never.catch(() => {});
    await other.rest();
    calledOff.abort();
    await expect(never).rejects.toThrow();
    expect(other.pieces).toHaveLength(2);
  });
});
