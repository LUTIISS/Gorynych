import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewBegun } from "@/api/calls";
import type { Attachment, Begun, Version } from "@/api/types";
import { createKeeper, type Unsaved } from "./keeper";

const isSame = (one?: Version, other?: Version) => one?.page === other?.page && one?.change === other?.change;

/** A pretended Mac with the rules of crates/core/src/begun.rs, and any number of pages that hear it. */
function mac() {
  const kept = new Map<string, Begun>();
  const over = new Set<string>();
  const hears: ((all: Begun[]) => void)[] = [];
  const requests: string[] = [];
  /** `isMute`: what happens is not told to the pages until `tell` is called. */
  const line = { isGone: false, isSlow: false, isMute: false };
  const tell = () => line.isMute || hears.forEach((hear) => hear([...kept.values()]));

  function keep(id: string, { files, seen, ...begun }: NewBegun): Begun {
    if (over.has(id)) throw new Error("over");
    if (begun.words.length > 50) throw new Error("too long");
    const held = kept.get(id);
    if (held?.version.page === begun.version.page && held.version.change >= begun.version.change) return held;
    if (held && held.version.page !== begun.version.page && !isSame(held.version, seen)) throw new Error("elsewhere");
    const next: Begun = { id, ...begun, files: files.map((id): Attachment => ({ id, name: id, size: 1 })), at: "" };
    kept.delete(id);
    kept.set(id, next);
    return next;
  }

  /** Whatever has come of it: a message, or nothing. */
  function end(id: string) {
    over.add(id);
    kept.delete(id);
    tell();
  }

  /** `left`: what the page before it could not bring. `windows`: chats that stand in windows of their own. */
  function page(name: string, { left, windows = new Set() }: { left?: Unsaved; windows?: Set<string> } = {}) {
    const shown: Record<string, string | undefined> = {};
    let count = 0;
    const reach = async <T>(what: string, act: () => T) => {
      requests.push(what);
      if (line.isGone) throw new Error();
      const answer = act();
      if (line.isSlow) await new Promise((resolve) => setTimeout(resolve, 3000));
      return answer;
    };
    const keeper = createKeeper({
      page: name,
      newId: () => `${name}${(count += 1)}`,
      keep: (id, begun, farewell) =>
        reach(`${farewell ? "farewell " : ""}${id}: ${begun.words}`, () => {
          const kept = keep(id, begun);
          tell();
          return kept;
        }),
      end: (id) => reach(`end ${id}`, () => end(id)),
      whyNot: (error) => (error as Error).message || undefined,
      chatOf: (place) => (place === "new" ? undefined : place),
      placeOf: ({ chatId }) => chatId ?? "new",
      isElsewhere: (place) => windows.has(place),
      changed: (place, draft) => (shown[place] = draft?.words),
    });
    if (left) keeper.goOnWith(left);
    hears.push(keeper.hear);
    keeper.hear([...kept.values()]);
    const words = (place = "c") => keeper.drafts.get()[place]?.words ?? "";
    return { ...keeper, words, shown, type: (words: string, place = "c") => keeper.write(place, { words }) };
  }

  const all = () => [...kept.values()].map(({ id, words }) => `${id}: ${words}`);
  return { page, end, all, requests, line, tell };
}

/** And a moment more, for everything that follows at once. */
const pass = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("what is written into a field", () => {
  it("is on the Mac a second after the last key, and also when nobody ever stops writing", async () => {
    const { page, all, requests } = mac();
    const phone = page("a");
    phone.type("П");
    await pass(900);
    phone.type("По");
    await pass(900);
    expect(all()).toEqual([]);
    await pass(100);
    expect(all()).toEqual(["a1: По"]);
    for (let letter = 1; letter <= 12; letter += 1) {
      phone.type(`По${"о".repeat(letter)}`);
      await pass(500);
    }
    expect(requests).toHaveLength(2);
    expect(all()).toEqual([`a1: По${"о".repeat(10)}`]);
  });

  it("stands in the same field on every device, and goes from all of them when it is sent", async () => {
    const { page, end } = mac();
    const [phone, mine] = [page("a"), page("b")];
    phone.write("c", { words: "С телефона", files: [{ id: "f", name: "f", size: 1 }], choice: { kind: "words", once: ["codex"] } });
    await pass(1000);
    expect(mine.drafts.get().c).toMatchObject({ words: "С телефона", files: [{ id: "f" }], choice: { once: ["codex"] } });
    expect(mine.shown.c).toBe("С телефона");
    mine.type("С телефона и дальше");
    await pass(1000);
    expect(phone.words()).toBe("С телефона и дальше");
    // The one who writes it hears nothing new of it.
    expect(mine.shown.c).toBe("С телефона");
    const id = mine.take("c")!;
    end(id);
    expect([phone.words(), mine.words()]).toEqual(["", ""]);
    expect(phone.shown.c).toBeUndefined();
    expect(page("d").words()).toBe("");
  });

  it("does not change under the fingers, and of two who write at once neither loses a word", async () => {
    const { page, all } = mac();
    const [phone, mine] = [page("a"), page("b")];
    phone.type("Начало");
    await pass(1000);
    phone.type("Начало с телефона");
    mine.type("Начало с Mac");
    await pass(1000);
    expect([phone.words(), mine.words()]).toEqual(["Начало с телефона", "Начало с Mac"]);
    expect(all()).toEqual(["a1: Начало с телефона", "b1: Начало с Mac"]);
    // Whoever comes later finds the last one, and the other one beside it.
    expect(page("d").words()).toBe("Начало с Mac");
  });

  it("is kept when what it had begun with was sent elsewhere meanwhile", async () => {
    const { page, end, all } = mac();
    const [phone, mine] = [page("a"), page("b")];
    phone.type("Почини");
    await pass(1000);
    phone.type("Почини и проверь");
    end(mine.take("c")!);
    expect(phone.words()).toBe("Почини и проверь");
    await pass(1000);
    expect(all()).toEqual(["a2: Почини и проверь"]);
    expect(mine.words()).toBe("Почини и проверь");
  });

  it("stays where it is while the answer to what it was sent with is missing, though the Mac has ended it", async () => {
    const { page, end, all, requests } = mac();
    const phone = page("p");
    phone.type("Собери главную", "new");
    await pass(1000);
    // A chat has come of it, and only the answer got lost. The Mac says that it is over before that is noticed here, or after it.
    expect(phone.offer("new")).toBe("p1");
    end("p1");
    phone.withdraw("p1", false);
    expect(phone.words("new"), "for the next try").toBe("Собери главную");
    await pass(1000);
    expect(all()).toEqual(["p2: Собери главную"]);
    expect(phone.offer("new")).toBe("p2");
    phone.withdraw("p2", false);
    end("p2");
    expect(phone.words("new"), "and for one more").toBe("Собери главную");
    await pass(1000);

    // This time the answer has come.
    expect(phone.offer("new")).toBe("p3");
    expect(phone.take("new")).toBe("p3");
    end("p3");
    await pass(1000);
    expect([phone.words("new"), all()]).toEqual(["", []]);
    expect(requests.filter((what) => what.startsWith("end"))).toEqual([]);
  });

  it("goes with what comes of it on another device, when nothing had come of it here", async () => {
    const { page, end, all, line, tell } = mac();
    const phone = page("p");
    for (const isSure of [true, false]) {
      phone.type("Собери главную", "new");
      await pass(1000);
      line.isGone = !isSure;
      const begun = phone.offer("new")!;
      phone.withdraw(begun, isSure);
      // Back from under the ground, it hears that the Mac still has it.
      line.isGone = false;
      if (!isSure) tell();
      end(begun);
      await pass(1000);
      expect([phone.words("new"), all()], `sure: ${isSure}`).toEqual(["", []]);
    }
  });

  it("does not come back into a field that it was sent from, however late the Mac speaks of it", async () => {
    const { page, line, tell } = mac();
    const phone = page("a");
    line.isMute = true;
    phone.type("Отправлю");
    await pass(1000);
    expect(phone.take("c")).toBe("a1");
    line.isMute = false;
    tell();
    expect(phone.words()).toBe("");
    expect(phone.isOver("a1")).toBe(true);
  });

  it("goes from the Mac as well when the field is emptied, as soon as that can be reached", async () => {
    const { page, all, line } = mac();
    const phone = page("a");
    phone.type("Сотру");
    await pass(1000);
    expect(all()).toEqual(["a1: Сотру"]);
    line.isGone = true;
    phone.type("");
    await pass(2000);
    line.isGone = false;
    await pass(5000);
    expect([phone.words(), all()]).toEqual(["", []]);
  });

  it("waits for the connection and goes as it is then", async () => {
    const { page, all, line, requests } = mac();
    const phone = page("a");
    line.isGone = true;
    phone.type("В тоннеле");
    await pass(19_000);
    phone.type("В тоннеле написал");
    await pass(2000);
    expect(requests.length).toBeLessThan(7);
    line.isGone = false;
    await pass(5000);
    expect(all()).toEqual(["a1: В тоннеле написал"]);
  });

  it("goes on its way once, also while the Mac is slow, and the rest follows", async () => {
    const { page, all, line, requests } = mac();
    const phone = page("a");
    line.isSlow = true;
    phone.type("Раз");
    await pass(1500);
    phone.type("Раз и два");
    await pass(1000);
    expect(requests).toEqual(["a1: Раз"]);
    await pass(3000);
    expect(all()).toEqual(["a1: Раз и два"]);
  });

  it("is not sent again and again when the Mac does not want it", async () => {
    const { page, requests } = mac();
    const phone = page("a");
    phone.type("Длинно ".repeat(20));
    await pass(60_000);
    expect(requests).toHaveLength(1);
    phone.type("Коротко");
    await pass(1000);
    expect(requests).toHaveLength(2);
  });

  it("is nothing to keep when only something beside the empty field was chosen", async () => {
    const { page, requests } = mac();
    const phone = page("a");
    phone.write("new", { choice: { kind: "new", projectId: "site" } });
    phone.type("   ");
    await pass(5000);
    expect(requests).toEqual([]);
    expect(phone.drafts.get().new?.choice).toMatchObject({ projectId: "site" });
  });

  it("stays in its own window until that is closed", async () => {
    const { page, tell } = mac();
    const windows = new Set(["c"]);
    const [main, own] = [page("a", { windows }), page("b")];
    own.type("В окне");
    await pass(1000);
    expect(main.words()).toBe("");
    windows.clear();
    tell();
    expect(main.words()).toBe("В окне");
  });
});

describe("a page that goes away", () => {
  it("hands what was begun over to a window, which believes the Mac when that was sent meanwhile", async () => {
    const { page, end } = mac();
    const main = page("a");
    main.type("В окно");
    await pass(1000);
    const c = main.handOver("c")!;
    expect(main.words()).toBe("");
    expect(page("b", { left: { drafts: { c }, ending: [] } }).words()).toBe("В окно");
    end("a1");
    expect(page("d", { left: { drafts: { c }, ending: [] } }).words()).toBe("");
  });

  it("says the last word at once, and the next one goes on with it", async () => {
    const { page, all, requests } = mac();
    const old = page("a");
    old.type("Половина сло");
    old.save(true);
    old.save(true);
    const next = page("b", { left: old.unsaved() });
    await pass(0);
    next.type("Половина слова");
    await pass(1000);
    expect(requests).toEqual(["farewell a1: Половина сло", "a1: Половина слова"]);
    expect(all()).toEqual(["a1: Половина слова"]);
  });

  it("says it again the next time when the last word was lost", async () => {
    const { page, line, requests } = mac();
    const phone = page("a");
    phone.type("В кармане");
    line.isGone = true;
    phone.save(true);
    await pass(0);
    phone.save(true);
    await pass(0);
    expect(requests).toEqual(["farewell a1: В кармане", "farewell a1: В кармане"]);
  });

  it("leaves what could not be said to the next one, with what is over", async () => {
    const { page, all, line } = mac();
    const old = page("a");
    old.type("Ненужное");
    old.type("Из окна поезда", "other");
    await pass(1000);
    line.isGone = true;
    old.type("");
    old.type("Из окна поезда видно", "other");
    old.save(true);
    line.isGone = false;
    const next = page("b", { left: old.unsaved() });
    expect([next.words(), next.words("other")]).toEqual(["", "Из окна поезда видно"]);
    await pass(1000);
    expect(all()).toEqual(["a2: Из окна поезда видно"]);
    expect(next.unsaved()).toBeUndefined();
  });

  it("does not bring back an older state than the Mac has", async () => {
    const { page, all } = mac();
    const old = page("a");
    old.type("Раньше");
    const left = old.unsaved();
    old.type("Раньше и позже");
    await pass(1000);
    const next = page("b", { left });
    expect(next.words()).toBe("Раньше и позже");
    await pass(1000);
    expect(all()).toEqual(["a1: Раньше и позже"]);
  });

  it("shows its last words once more when it cannot know whether they were sent elsewhere", async () => {
    const { page, all, end } = mac();
    const old = page("a");
    old.type("Начал");
    await pass(1000);
    old.type("Начал и ушёл");
    const left = old.unsaved();
    old.save(true);
    end("a1");
    const next = page("b", { left });
    await pass(1000);
    expect([next.words(), all()]).toEqual(["Начал и ушёл", ["b1: Начал и ушёл"]]);
  });
});

describe("two drafts of one chat", () => {
  it("change places, and the first one is safe before the other comes", async () => {
    const { page, all, line } = mac();
    const [phone, mine] = [page("a"), page("b")];
    phone.type("С телефона");
    mine.type("С Mac");
    await pass(1000);
    const other = { id: "a1", chatId: "c", words: "С телефона", version: { page: "a", change: 1 }, at: "" };
    mine.type("С Mac, дальше");
    line.isGone = true;
    expect(await mine.swap("c", other)).toBe(false);
    expect(mine.words()).toBe("С Mac, дальше");
    line.isGone = false;
    expect(await mine.swap("c", other)).toBe(true);
    expect(mine.words()).toBe("С телефона");
    expect(all().sort()).toEqual(["a1: С телефона", "b1: С Mac, дальше"]);
  });
});
